import { seatsHeldSql } from './seats-taken.ts'
import type { PersonId } from '../people.ts'
import { and, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { type Db, db, schema } from '../db/index.ts'
import { ensureUser } from '../db/users.ts'
import { isWithoutPlace } from './claims.ts'
import { rearmStatement } from '../jobs/arm.ts'
import { placeJob } from '../jobs/place.ts'
import { roleJob } from '../hub/game-role.ts'
import { asksForSeat } from './seat-asks.ts'
import { forgetPlace, nextInQueue } from './forming-signup.ts'
import { characterFromSignup } from './signup-character.ts'
import { takenOff } from './seat-record.ts'
import { dropLostAnswers, settleUpcoming } from './starting.ts'
import { InvalidCampaign } from './write.ts'
import { SITES, type Site } from '../sites.ts'
import { circleIsStaging, stagingIsSettled } from '../projection/staging.ts'
import { HOME_CIRCLE, circleOf } from '../circles/index.ts'

/**
 * The roster, edited from the console. Same shape as every other write here: the
 * domain function does the work and puts its audit row in the same batch.
 *
 * A person new to Kith is added by their Discord id: `ensureUser` makes the row
 * they may well not have yet.
 */
export interface MemberInput {
  userId: PersonId
  role?: 'gm' | 'player'
  characterName?: string | null
  /** A ghost keeps the seat but is left out of everything that reaches the table (`ghosts.ts`). */
  ghost?: boolean
}

const ROLES = ['gm', 'player'] as const

/** A write that would leave a campaign with nobody to ask when a player can't make it. */
export class LastGm extends Error {}

/**
 * The end of a write that takes a GM away: fails it, and so undoes all of it,
 * where no GM with an account that's on is left. Asked inside the write, so two
 * GMs standing down together can't both go. SQLite has no way to refuse a batch
 * by name, so it is handed JSON that can't be read. A GM whose own account is
 * off wasn't being asked (`gmOf`), so they may go.
 */
function stillHasGm(env: Env, campaignId: string, userId: PersonId) {
  const { campaigns, users } = schema
  return db(env)
    .select({ none: sql`json('{' || ${campaigns.id})` })
    .from(campaigns)
    .innerJoin(users, eq(users.id, userId))
    .where(
      and(
        eq(campaigns.id, campaignId),
        isNull(users.offAt),
        sql`NOT EXISTS (SELECT 1 FROM campaign_members m JOIN users u ON u.discord_id = m.user_id
          WHERE m.campaign_id = ${campaignId} AND m.role = 'gm' AND u.off_at IS NULL)`
      )
    )
}

/** Refuse a player more than a game site the campaign is linked to has seats for. */
async function roomOnSites(env: Env, campaignId: string, userId: PersonId): Promise<void> {
  const row = await env.DB.prepare(
    `SELECT site, takes FROM site_links WHERE campaign_id = ?1 AND takes <= ${seatsHeldSql('?1', '?2')}
     ORDER BY takes LIMIT 1`
  )
    .bind(campaignId, userId)
    .first<{ site: Site; takes: number }>()
  if (row)
    throw new InvalidCampaign(
      `It is on ${SITES[row.site].name} too, which takes ${row.takes} players at most.`
    )
}

async function orLastGm(write: Promise<unknown>): Promise<void> {
  const said = (error: unknown): boolean =>
    error instanceof Error && (error.message.includes('malformed JSON') || said(error.cause))
  try {
    await write
  } catch (error) {
    throw said(error) ? new LastGm() : error
  }
}

export async function putMember(
  env: Env,
  campaignId: string,
  asked: MemberInput,
  actor: PersonId,
  /** Refuse (`LastGm`) to leave the campaign with no GM to ask. */
  keepGm = false
): Promise<void> {
  let input = asked
  if (!input.userId?.trim()) throw new InvalidCampaign('a roster row needs a person')
  // The column has no CHECK behind it — `campaign_members` could have kept one,
  // but the type is the only thing standing between JSON and the row, and a type
  // does not survive `await c.req.json()`. "OWNER" used to be stored happily.
  if (input.role !== undefined && !ROLES.includes(input.role)) {
    throw new InvalidCampaign(`a roster role is gm or player — not ${JSON.stringify(input.role)}`)
  }

  const campaign = await db(env)
    .select({ state: schema.campaigns.state })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .get()
  if (!campaign) throw new InvalidCampaign(`no campaign ${campaignId}`)

  input = { ...input, userId: await ensureUser(env, input.userId) }

  const before = await db(env)
    .select()
    .from(schema.campaignMembers)
    .where(
      and(
        eq(schema.campaignMembers.campaignId, campaignId),
        eq(schema.campaignMembers.userId, input.userId)
      )
    )
    .get()

  // A GM runs the table, so a GM is never a ghost: the can't-make-it call and
  // the recap go to them. Make them a player first.
  const role = input.role ?? before?.role ?? 'player'
  const ghost = input.ghost ?? (role === 'gm' ? false : undefined)
  if (role === 'gm' && input.ghost === true) {
    throw new InvalidCampaign('A GM can’t be a ghost. Make them a player first.')
  }
  const plays = role === 'player' && ghost !== true
  if (plays && !(before?.role === 'player' && before.ghost !== 1))
    await roomOnSites(env, campaignId, input.userId)
  // Somebody new who Discord already said is a bot comes in a ghost.
  const bornGhost =
    !before && ghost === undefined
      ? (
          await db(env)
            .select({ bot: schema.users.bot })
            .from(schema.users)
            .where(eq(schema.users.id, input.userId))
            .get()
        )?.bot === 1
      : false

  const row = {
    ...(input.role === undefined ? {} : { role: input.role }),
    ...(input.characterName === undefined ? {} : { characterName: input.characterName }),
    // Another name is one written here, not the one a game site saved. Over none on the
    // roster it may be their signup's, so the record leaves where it is from unsaid.
    ...(input.characterName === undefined ||
    !before?.characterName ||
    input.characterName === before.characterName
      ? {}
      : { characterSite: 'kith' }),
    ...(ghost === undefined ? (bornGhost ? { ghost: 1 } : {}) : { ghost: ghost ? 1 : 0 })
  }

  const played = before?.role === 'player' && before.ghost !== 1
  const d = db(env)
  const { campaignMembers: members, signups } = schema
  // Its Discord role was theirs when they signed up: their first roster row is no second time.
  const hadRole =
    !before &&
    (await d
      .select({ state: signups.state })
      .from(signups)
      .where(
        and(
          eq(signups.targetType, 'campaign_forming'),
          eq(signups.targetId, campaignId),
          eq(signups.userId, input.userId),
          inArray(signups.state, ['in', 'waitlisted'])
        )
      )
      .get()) !== undefined
  // The character's part is written after, over the one a signed-up player brings.
  const { characterName: _name, characterSite: _site, ...rest } = row
  const characterName = input.characterName ?? null
  // No character has no sheet, nor one put on under another name than their signup's its sheet.
  const sheet =
    characterName === null || !before?.characterName
      ? {
          characterSheetUrl: sql`CASE WHEN ${characterName} IS NOT NULL
            AND character_name IS ${characterName} THEN character_sheet_url END`
        }
      : {}
  const write = d.batch([
    d
      .insert(members)
      .values({ campaignId, userId: input.userId, ...rest })
      .onConflictDoUpdate({
        target: [members.campaignId, members.userId],
        // An upsert that was told nothing still has to be a valid `set`, and
        // touching `joined_at` would rewrite when somebody joined.
        set: Object.keys(rest).length > 0 ? rest : { userId: input.userId }
      }),
    ...(role === 'player' ? [characterFromSignup(d, input.userId, campaignId)] : []),
    ...(input.characterName === undefined
      ? []
      : [
          d
            .update(members)
            .set({
              characterName,
              ...sheet,
              // Another name is one written here, not the one a game site saved.
              characterSite: sql`CASE WHEN ${members.characterName} IS ${characterName}
                THEN ${members.characterSite} ELSE 'kith' END`
            })
            .where(and(eq(members.campaignId, campaignId), eq(members.userId, input.userId))),
          // Who gave their signup one plays one character on both.
          d
            .update(signups)
            .set({
              characterName,
              ...sheet,
              characterSite: sql`(SELECT m.character_site FROM ${members} m
                WHERE m.campaign_id = ${campaignId} AND m.user_id = ${input.userId})`
            })
            .where(
              and(
                eq(signups.targetType, 'campaign_forming'),
                eq(signups.targetId, campaignId),
                eq(signups.userId, input.userId),
                isNotNull(signups.characterName)
              )
            )
        ]),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action: before ? 'member.update' : 'member.add',
      targetType: 'campaign',
      targetId: campaignId,
      detail: {
        userId: input.userId,
        before: before
          ? { role: before.role, characterName: before.characterName, ghost: before.ghost }
          : null,
        after: row
      }
    }),
    // A ghost isn't counted (`isCounted`), so nor is a date they ticked before.
    ...((ghost || bornGhost) && !before?.ghost ? leavePolls(env, campaignId, input.userId) : []),
    ...(keepGm && before?.role === 'gm' && role !== 'gm'
      ? [stillHasGm(env, campaignId, input.userId)]
      : []),
    // The seat they had, as a player or by a signup, may be free: they run it, or don't play.
    ...(campaign.state === 'FORMING' && (role === 'gm' || ghost || bornGhost)
      ? nextInQueue(d, campaignId)
      : []),
    // Playing here now, and not before (new, a GM made a player, a ghost brought back):
    // playing on its linked game sites' campaigns too.
    ...(role === 'player' && !(ghost ?? (before ? before.ghost === 1 : bornGhost)) && !played
      ? [
          rearmStatement(d, [
            placeJob(input.userId, campaignId, 'counted'),
            ...(hadRole ? [] : [roleJob(input.userId, campaignId)])
          ]),
          asksForSeat(d, campaignId, input.userId)
        ]
      : [])
  ])
  await orLastGm(write)
}

/**
 * The signup somebody came to a table by, given up with their seat: one still
 * standing would have them a member, and one `in` seat them again. `placeless`
 * leaves a seat among a forming table's signups, which is theirs apart from
 * the roster.
 */
export const giveUpSignup = (d: Db, campaignId: string, userId: PersonId, placeless = false) =>
  d
    .update(schema.signups)
    .set({ state: 'out', updatedAt: sql`(unixepoch())` })
    .where(
      and(
        eq(schema.signups.targetType, 'campaign_forming'),
        eq(schema.signups.targetId, campaignId),
        eq(schema.signups.userId, userId),
        placeless ? ne(schema.signups.state, 'in') : undefined
      )
    )

export async function removeMember(
  env: Env,
  campaignId: string,
  userId: PersonId,
  actor: PersonId,
  {
    via,
    keepGm = false
  }: {
    /** The game site its GM took them off on, if not here. */
    via?: string | undefined
    /** As in `putMember`. */
    keepGm?: boolean
  } = {}
): Promise<void> {
  const d = db(env)
  const where = and(
    eq(schema.campaignMembers.campaignId, campaignId),
    eq(schema.campaignMembers.userId, userId)
  )

  const existing = await d.select().from(schema.campaignMembers).where(where).get()

  // Nobody was on the roster to remove. Not an error — the outcome asked for is
  // the outcome — but not history either.
  if (!existing) return

  const campaign = await d
    .select({ id: schema.campaigns.id, state: schema.campaigns.state })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .get()

  const running = campaign?.state === 'RUNNING' || campaign?.state === 'HIATUS'

  // The delete and its audit row go together, like every other write in this
  // phase. Removing somebody and then failing to record it is the one outcome
  // the log cannot be read around afterwards.
  const write = d.batch([
    d.delete(schema.campaignMembers).where(where),
    takenOff(
      d,
      campaignId,
      userId,
      { actor, via },
      {
        role: existing.role,
        characterName: existing.characterName
      }
    ),
    giveUpSignup(d, campaignId, userId, campaign?.state === 'FORMING'),
    forgetPlace(d, campaignId, userId),
    // Their seat goes to the first in the queue, unless a signup of theirs still holds it.
    ...(campaign?.state === 'FORMING' ? nextInQueue(d, campaignId) : []),
    // A running table counts a guest's answer, so theirs would still say they are coming.
    ...(running ? dropLostAnswers(env, campaignId, userId, { ahead: true }) : []),
    // Off its linked game sites too, whatever becomes of the rest of this.
    rearmStatement(d, [placeJob(userId, campaignId, 'gaveUp')]),
    ...(keepGm && existing.role === 'gm' ? [stillHasGm(env, campaignId, userId)] : [])
  ])
  await orLastGm(write)

  // Signed up too, they are still at a forming table; if not, their answers go.
  if (await isWithoutPlace(env, campaign ?? null, userId))
    await d.batch(dropLostAnswers(env, campaignId, userId))
  await settleUpcoming(env, campaignId, 'leave')
}

/**
 * Made a ghost, their days no longer count towards the date an open poll picks, nor put them
 * down as coming on it (`carryOver`), and a poll they opened isn't theirs to decide. What they
 * answered of sessions stays.
 */
function leavePolls(env: Env, campaignId: string, userId: PersonId) {
  const d = db(env)
  const { datePolls, pollDates, pollResponses } = schema
  const open = and(eq(datePolls.campaignId, campaignId), eq(datePolls.status, 'open'))
  const dates = d
    .select({ id: pollDates.id })
    .from(pollDates)
    .innerJoin(datePolls, eq(datePolls.id, pollDates.pollId))
    .where(open)
  return [
    d
      .delete(pollResponses)
      .where(and(eq(pollResponses.userId, userId), inArray(pollResponses.pollDateId, dates))),
    d
      .update(datePolls)
      .set({ openedBy: null })
      .where(and(open, eq(datePolls.openedBy, userId)))
  ] as const
}

/**
 * Leaving the roster is not the same as never having been on it. Their
 * attendance rows for what was played stay — they answered, and that answer is still true of them —
 * which is the same reasoning `attendanceRows` uses when it keeps somebody who
 * answered and then left.
 */
export function rosterRows(env: Env, campaignId: string) {
  return db(env)
    .select({
      userId: schema.campaignMembers.userId,
      role: schema.campaignMembers.role,
      characterName: schema.campaignMembers.characterName,
      ghost: schema.campaignMembers.ghost,
      joinedAt: schema.campaignMembers.joinedAt,
      username: schema.users.username,
      globalName: schema.users.globalName
    })
    .from(schema.campaignMembers)
    .leftJoin(schema.users, eq(schema.campaignMembers.userId, schema.users.id))
    .where(eq(schema.campaignMembers.campaignId, campaignId))
    .orderBy(schema.campaignMembers.joinedAt)
    .all()
}

export interface GameInput {
  name: string
  minPlayers?: number | null
  maxPlayers?: number | null
  defaultDurationMinutes?: number | null
  /** A test game: its game days post to the Staging channels (src/projection/staging.ts). */
  staging?: boolean
}

export class InvalidGame extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidGame'
  }
}

/** A new game whose name comes out as a game this circle already has. */
export class GameExists extends InvalidGame {
  constructor(message = 'this circle already has a game by that name') {
    super(message)
    this.name = 'GameExists'
  }
}

function validateGame(input: Partial<GameInput>): void {
  // Required, not merely non-empty. Without a name a create reached
  // `slug(undefined)` and an edit wrote `name: undefined`, which drizzle drops —
  // so the request said it had worked and had changed nothing.
  if (typeof input.name !== 'string' || input.name.trim() === '') {
    throw new InvalidGame('a game needs a name')
  }
  for (const field of ['minPlayers', 'maxPlayers', 'defaultDurationMinutes'] as const) {
    const value = input[field]
    if (value != null && value <= 0) throw new InvalidGame(`${field} must be positive`)
  }
  // The CHECK on `games` says this too — it is a new table, so it could keep one
  // — and saying it here as well is what turns a constraint failure into a
  // sentence somebody can act on.
  if (input.minPlayers != null && input.maxPlayers != null && input.minPlayers > input.maxPlayers) {
    throw new InvalidGame('a game cannot need more players than it seats')
  }
}

export async function putGame(
  env: Env,
  id: string | undefined,
  input: GameInput,
  actor: PersonId,
  circleId: string = HOME_CIRCLE
): Promise<string> {
  validateGame(input)
  // Everything made in a test circle is a test, and stays one.
  if (await circleIsStaging(env, circleId)) {
    if (input.staging === false)
      throw new InvalidGame('its circle is a test circle, so it stays a test')
    input = { ...input, staging: true }
  }

  const gameId = id ?? slug(input.name)
  const before = await db(env).select().from(schema.games).where(eq(schema.games.id, gameId)).get()
  // A game is written in one circle (the console's is `HOME_CIRCLE`). A slug
  // another circle already holds is theirs: writing it would rename their game.
  if (before && circleOf(before) !== circleId) {
    // A conflict on a new game (409), a refusal on an edit (400): either way, theirs stays theirs.
    throw new GameExists(
      'another circle already has a game by that name; give this one another name'
    )
  }
  // No id means a new game. A name that slugs to one already here ("Blades in
  // the Dark!" beside "Blades in the Dark") is that game, and is not overwritten.
  if (before && id === undefined) throw new GameExists()
  if (
    before &&
    input.staging !== undefined &&
    (input.staging ? 1 : 0) !== before.staging &&
    ((await stagingIsSettled(env, { gameId })) ||
      (await db(env)
        .select({ id: schema.campaigns.id })
        .from(schema.campaigns)
        .where(eq(schema.campaigns.gameId, gameId))
        .get()))
  ) {
    throw new InvalidGame(
      'a game a campaign plays, or one with polls, cannot become a test or stop being one; make a new one instead'
    )
  }

  const row = {
    name: input.name,
    ...(input.minPlayers === undefined ? {} : { minPlayers: input.minPlayers }),
    ...(input.maxPlayers === undefined ? {} : { maxPlayers: input.maxPlayers }),
    ...(input.defaultDurationMinutes === undefined
      ? {}
      : { defaultDurationMinutes: input.defaultDurationMinutes }),
    ...(input.staging === undefined ? {} : { staging: input.staging ? 1 : 0 })
  }

  const d = db(env)
  // A game is made in the circle that asked. An edit keeps the circle it
  // has: `row` carries none, so the update never moves it. A new game is a
  // plain insert, so two made at once under one slug can't write over each
  // other: the second fails on the key, and the batch with its audit row.
  const insert = d.insert(schema.games).values({ id: gameId, circleId, ...row })
  const write =
    id === undefined
      ? insert
      : insert.onConflictDoUpdate({
          target: schema.games.id,
          set: { ...row, updatedAt: sql`(unixepoch())` }
        })
  await d
    .batch([
      write,
      d.insert(schema.auditLog).values({
        id: crypto.randomUUID(),
        actorUserId: actor,
        action: before ? 'game.update' : 'game.create',
        targetType: 'game',
        targetId: gameId,
        detail: { before: before ?? null, after: row }
      })
    ])
    .catch(async (error: unknown) => {
      const said = `${String(error)} ${String((error as { cause?: unknown }).cause ?? '')}`
      if (id === undefined && /UNIQUE constraint failed: games\.id/.test(said)) {
        // Made a moment ago, by this circle or by another one: say which.
        const winner = await db(env)
          .select({ circleId: schema.games.circleId })
          .from(schema.games)
          .where(eq(schema.games.id, gameId))
          .get()
        if (!winner)
          throw new GameExists('somebody else was saving a game by that name just then; try again')
        if (circleOf(winner) !== circleId) {
          throw new GameExists(
            'another circle already has a game by that name; give this one another name'
          )
        }
        throw new GameExists()
      }
      throw error
    })

  return gameId
}

function slug(name: string): string {
  const out = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!out) throw new InvalidGame(`cannot make an id out of ${JSON.stringify(name)}`)
  return out
}
