import type { PersonId } from '../people.ts'
import { and, eq, gt, inArray, isNotNull, isNull, or, max, ne, notExists, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { SESSION_MOVED } from '../db/audit.ts'
import { slugify } from '../db/seed-sql.ts'
import { circleIsStaging, stagingIsSettled } from '../projection/staging.ts'
import { isTimeZone } from '../db/settings.ts'
import { campaignZone } from './clock.ts'
import { usualMinutes } from '../sessions/add.ts'
import { assumeJob } from '../attendance/assume.ts'
import { rearmStatement } from '../jobs/arm.ts'
import { bumpIcsSequence } from '../ics/sequence.ts'
import {
  heldTimes,
  isHeld,
  PLACEHOLDER_LOCATION,
  placeholderLocation,
  slotId
} from './materialise.ts'
import {
  isGameTime,
  nextEvening,
  occurrencesFrom,
  sameTimeDaysLater,
  type Cadenced
} from './recurrence.ts'
import { startsLike, startsOf, type Rezoned } from './starts.ts'
import { HOME_CIRCLE, circleOf } from '../circles/index.ts'
import { GAME_SITES } from '../db/site-tables.ts'
import { KITH_ID } from '../sites.ts'

/**
 * Creating and editing a campaign, with the audit row in the same batch as the
 * change.
 *
 * This is the domain function, not a route handler: the console calls it, and so
 * does anything else that ever needs to. #25's last bullet is that every write
 * goes through the same functions as the bot and lands in `audit_log`, and the
 * only way to keep that true is for there to be nowhere else to write from.
 *
 * `state` is deliberately not writable here. A campaign moves through its
 * lifecycle by `transition` and by nothing else — a form that could set it to
 * CONCLUDED would be a second way to do the one thing that is meant to have one.
 */
export interface CampaignInput {
  name: string
  kind: 'run' | 'play' | 'tracked'
  gameId?: string | null
  discordChannelId?: string | null
  discordRoleId?: string | null
  discordVoiceChannelId?: string | null
  colour?: number | null
  locationType?: 'external' | 'voice'
  /** Where its sessions meet unless one says otherwise; blank or null for nowhere in particular. */
  usualPlace?: string | null
  recurrenceAnchor?: number | null
  intervalWeeks?: number | null
  /** How long a regular session runs, or null for its game's usual length. */
  durationMinutes?: number | null
  /** Its own time zone, or null for its circle's. */
  timezone?: string | null
  quorum?: number | null
  capacity?: number | null
  maxSessions?: number | null
  firstSessionNumber?: number
  /** Whether a date poll for this campaign may close itself. Off by default. */
  autoResolvePolls?: boolean
  /** A test campaign: its posts go to the Staging channels (src/projection/staging.ts). */
  staging?: boolean
  /** The day-of reminder's hour, 0 to 23, or null for its circle's. */
  dayOfHour?: number | null
  /** Whether its players are DMed too (`src/attendance/player-dm.ts`). */
  playerDms?: boolean
  /** Whether people may ask to join from its page. On by default. */
  acceptingSignups?: boolean
}

export class InvalidCampaign extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidCampaign'
  }
}

/**
 * The rules that could not live in a CHECK, because adding one to `campaigns`
 * means rebuilding a referenced table and in D1 that cascades its children away
 * (docs/GOTCHAS.md). They live here instead, in the code that writes the column,
 * which is where #77 said they would.
 */
const KINDS = ['run', 'play', 'tracked'] as const

/**
 * `merged` is the row as it will be *after* this request, which is not the same
 * as the request. A PATCH sends only what changed, so checking a rule against
 * the body alone refuses `{intervalWeeks: 3}` in a campaign that already has an
 * anchor — a valid edit, rejected for a field it did not mention.
 */
export function validate(
  input: Partial<CampaignInput>,
  merged: Partial<CampaignInput> = input
): void {
  if (input.name !== undefined && input.name.trim() === '') {
    throw new InvalidCampaign('a campaign needs a name')
  }
  if (input.kind !== undefined && !KINDS.includes(input.kind)) {
    throw new InvalidCampaign(`kind is run, play or tracked — not ${JSON.stringify(input.kind)}`)
  }
  if (input.timezone != null && !isTimeZone(input.timezone)) {
    throw new InvalidCampaign('that is not a time zone Kith.town knows')
  }
  if (input.intervalWeeks != null && input.intervalWeeks <= 0) {
    throw new InvalidCampaign(
      `interval_weeks must be positive, not ${input.intervalWeeks} — a cadence of zero never advances`
    )
  }
  if (input.recurrenceAnchor != null && !isGameTime(input.recurrenceAnchor)) {
    throw new InvalidCampaign('that session is not at a date a game could be; send unix seconds')
  }
  if (input.firstSessionNumber != null && input.firstSessionNumber < 0) {
    throw new InvalidCampaign('a campaign cannot start at a negative session number')
  }
  if (input.maxSessions != null && input.maxSessions <= 0) {
    throw new InvalidCampaign('a campaign with no sessions left to play is concluded, not capped')
  }
  // A cadence is both halves or neither: an anchor with no interval never
  // produces anything, and an interval with no anchor has nothing to count from.
  // Asked only of a request that touches it: a closed date poll leaves an anchor
  // alone (`src/polls/anchor.ts`), and such a campaign can still be renamed.
  const anchor = merged.recurrenceAnchor
  const interval = merged.intervalWeeks
  const cadence = input.recurrenceAnchor !== undefined || input.intervalWeeks !== undefined
  if (cadence && (anchor == null) !== (interval == null)) {
    throw new InvalidCampaign('a cadence needs both an anchor and an interval, or neither')
  }
  // `== null` catches the absent case as well as the explicit null: asking for a
  // voice campaign and simply not mentioning a channel is the common way to get
  // this wrong, and it used to be accepted.
  if (merged.locationType === 'voice' && merged.discordVoiceChannelId == null) {
    throw new InvalidCampaign('a voice campaign needs the voice channel id')
  }
}

export async function createCampaign(
  env: Env,
  input: CampaignInput,
  actor: PersonId,
  circleId: string = HOME_CIRCLE
): Promise<string> {
  // Required on a create in a way they are not on an edit. Without this, a body
  // with no kind reached the NOT NULL constraint as a 500, and one with no name
  // reached `slugify(undefined)` — both of which are a bad request wearing a
  // fault's clothes.
  if (typeof input.name !== 'string' || input.name.trim() === '') {
    throw new InvalidCampaign('a campaign needs a name')
  }
  if (input.kind === undefined) {
    throw new InvalidCampaign('a campaign needs a kind: run, play or tracked')
  }
  validate(input)
  // Everything made in a test circle is a test.
  if (await circleIsStaging(env, circleId)) {
    if (input.staging === false)
      throw new InvalidCampaign('its circle is a test circle, so it stays a test')
    input = { ...input, staging: true }
  }

  const id = slugify(input.name)
  const existing = await db(env)
    .select({ id: schema.campaigns.id })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, id))
    .get()
  // Ids are Kith-wide, so the table holding the name may be another circle's,
  // or hidden: say only that the name is taken.
  if (existing) throw new InvalidCampaign('that name is taken; give the campaign another one')

  const d = db(env)
  await d.batch([
    d.insert(schema.campaigns).values({
      id,
      // The circle it was made in: the dashboard names it; the console's is `HOME_CIRCLE`.
      circleId,
      name: input.name,
      kind: input.kind,
      ...columns(input)
    }),
    // Whoever makes it is its GM, until they hand it over on Party: with none,
    // a player who can't make it puts a session on hold and nobody is asked.
    // One Kith.town doesn't run has a GM of its own.
    ...(input.kind === 'run'
      ? [
          d
            .insert(schema.campaignMembers)
            .values({ campaignId: id, userId: actor, role: 'gm' as const })
        ]
      : []),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action: 'campaign.create',
      targetType: 'campaign',
      targetId: id,
      detail: { after: columns(input) }
    })
  ])

  // FORMING by default, and nobody gets to skip that here: starting a campaign
  // is what seats whoever signed up, and it goes through `transition`.
  return id
}

export async function updateCampaign(
  env: Env,
  id: string,
  input: Partial<CampaignInput>,
  actor: PersonId
): Promise<void> {
  const before = await db(env)
    .select()
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, id))
    .get()
  if (!before) throw new InvalidCampaign(`no campaign ${id}`)

  // The row as it will be afterwards, not the request. See `validate`.
  validate(input, { ...(before as unknown as Partial<CampaignInput>), ...input })

  const changes = columns(input)
  const zoneWas =
    changes.timezone === undefined ? undefined : await zoneLeft(env, before, changes.timezone)
  const zone = await campaignZone(env, { ...before, ...changes } as typeof before)
  const { recurrenceAnchor: chosen = before.recurrenceAnchor } = changes
  // Another time zone changes what the clock says, never when it next meets.
  const kept =
    zoneWas !== undefined && chosen === before.recurrenceAnchor
      ? anchorKept(before, zoneWas, zone)
      : undefined
  if (kept !== undefined) changes.recurrenceAnchor = kept
  const after = { ...before, ...changes } as typeof before
  const rezoned =
    zoneWas === undefined
      ? undefined
      : { from: zoneWas, sameStart: kept !== undefined || startStays(before, zoneWas, after, zone) }
  // A cadence where there was none: carry on from the numbers already used.
  const anchor = changes.recurrenceAnchor ?? before.recurrenceAnchor
  const interval = changes.intervalWeeks ?? before.intervalWeeks
  if (
    (before.recurrenceAnchor === null || before.intervalWeeks === null) &&
    anchor != null &&
    interval != null &&
    input.firstSessionNumber === undefined
  ) {
    const first = await numberCarriedOn(env, after, anchor, interval)
    if (first !== undefined) changes.firstSessionNumber = first
  }
  if (Object.keys(changes).length === 0) return
  if (changes.staging === 0 && (await circleIsStaging(env, circleOf(before)))) {
    throw new InvalidCampaign('its circle is a test circle, so it stays a test')
  }
  if (
    changes.staging !== undefined &&
    changes.staging !== before.staging &&
    (await stagingIsSettled(env, { campaignId: id }))
  ) {
    throw new InvalidCampaign(
      'a campaign with sessions or polls cannot become a test or stop being one; make a new one instead'
    )
  }

  const d = db(env)
  const closing =
    changes.durationMinutes === undefined || changes.durationMinutes === before.durationMinutes
      ? []
      : await newClosingTime(env, before, after, rezoned)
  await d.batch([
    d
      .update(schema.campaigns)
      .set({ ...changes, updatedAt: sql`(unixepoch())` })
      .where(eq(schema.campaigns.id, id)),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action: 'campaign.update',
      targetType: 'campaign',
      targetId: id,
      // Only the fields that moved, and both sides of each. A diff is what makes
      // the log answer "who changed this, and to what" a year later.
      detail: {
        before: pick(before, Object.keys(changes)),
        after: changes,
        ...(rezoned ? { rezoned } : {})
      }
    }),
    ...closing,
    ...(await newUsualPlace(env, before, after)),
    // The game sites show the name too, and are told it (`src/site-changed.ts`): never
    // of an id too long for them, which none is linked to.
    ...(changes.name === undefined || changes.name === before.name || !KITH_ID.test(id)
      ? []
      : GAME_SITES.map(site => {
          const name = changes.name as string
          return d
            .insert(schema.siteRenames)
            .values({ campaignId: id, site, name, triedAt: 0 })
            .onConflictDoUpdate({
              target: [schema.siteRenames.campaignId, schema.siteRenames.site],
              // Its wait stays: the last name may still be on its way there, to land after this one.
              set: { name }
            })
        }))
  ])
}

/** The zone a campaign was in, when picking `next` (null for its circle's) takes it to another. */
async function zoneLeft(
  env: Env,
  before: typeof schema.campaigns.$inferSelect,
  next: string | null
): Promise<string | undefined> {
  const was = await campaignZone(env, before)
  return was === (await campaignZone(env, { ...before, timezone: next })) ? undefined : was
}

/**
 * The anchor that keeps a campaign's next regular evening at the same moment in
 * a new time zone, with its numbering; undefined when it has no cadence.
 * Repeating the old anchor in a zone whose clocks change on other days, or not
 * at all, would move every evening by an hour. Sessions already made keep
 * their times.
 */
function anchorKept(before: Cadenced, was: string, now: string): number | undefined {
  const next = nextEvening(before, was)
  if (!next || before.intervalWeeks === null) return undefined
  const days = (before.firstSessionNumber - next.number) * before.intervalWeeks * 7
  const anchor = sameTimeDaysLater(next.startsAt, days, now)
  // The new zone's clocks can have skipped that time on the first evening's own
  // day. No anchor there keeps it, so its GM says where to count from.
  if (!startsLike({ anchor, zone: now }, next.startsAt)) {
    throw new InvalidCampaign(
      'the clocks in that time zone skipped this time on its first day; choose a later session it counts from, and its number, along with it'
    )
  }
  return anchor
}

/**
 * Whether a new schedule in a new zone starts when the old one did. Asked of
 * its next evening, since two anchors either side of a clock change can read
 * the same for starts an hour apart.
 */
function startStays(before: Cadenced, was: string, after: Cadenced, now: string): boolean {
  const next = nextEvening(after, now)
  if (!next || before.recurrenceAnchor === null) return false
  return startsLike({ anchor: before.recurrenceAnchor, zone: was }, next.startsAt)
}

/**
 * A new closing time, on the regular sessions still to come. One that was
 * moved keeps the hours it was given, one under way is left alone, and so are
 * all of them when the start changes too: a session already made keeps its
 * start, so the new length would close it at a time nobody chose. Nobody is
 * told, since when to turn up hasn't changed; the events and calendars follow.
 */
async function newClosingTime(
  env: Env,
  before: typeof schema.campaigns.$inferSelect,
  after: typeof schema.campaigns.$inferSelect,
  rezoned: Rezoned | undefined
) {
  const { auditLog, sessions } = schema
  // With no schedule before or after, there are no regular sessions to follow it.
  if (before.recurrenceAnchor === null || after.recurrenceAnchor === null) return []
  const now = { anchor: after.recurrenceAnchor, zone: await campaignZone(env, after) }
  const was = { anchor: before.recurrenceAnchor, zone: rezoned?.from ?? now.zone }
  if (!(rezoned?.sameStart ?? startsLike(now, was.anchor))) return []
  const starts = [now, ...(await startsOf(env, before.id, was))]
  const seconds = (await usualMinutes(env, after)) * 60
  const nowUnix = Math.floor(Date.now() / 1000)
  const d = db(env)
  const ahead = await d
    .select({ id: sessions.id, startsAt: sessions.startsAt, state: sessions.state })
    .from(sessions)
    .where(
      and(
        eq(sessions.campaignId, before.id),
        isNotNull(sessions.number),
        gt(sessions.startsAt, nowUnix),
        ne(sessions.endsAt, sql`${sessions.startsAt} + ${seconds}`),
        // One called off too: it may be put back on.
        ne(sessions.state, 'PLAYED'),
        notExists(
          d
            .select({ id: auditLog.id })
            .from(auditLog)
            .where(
              and(
                eq(auditLog.targetType, 'session'),
                eq(auditLog.targetId, sessions.id),
                eq(auditLog.action, SESSION_MOVED),
                // A new place alone, typed in the calendar, is on the record as a move too.
                sql`(json_extract(${auditLog.detail}, '$.before.startsAt') <> json_extract(${auditLog.detail}, '$.after.startsAt')
                  OR json_extract(${auditLog.detail}, '$.before.endsAt') <> json_extract(${auditLog.detail}, '$.after.endsAt'))`
              )
            )
        )
      )
    )
    .all()
  // One added by hand has the hours its GM picked, whatever its number.
  // One made before the start last changed kept its old start, so its old closing time too.
  const made = ahead.filter(
    ({ id, startsAt }) =>
      id.startsWith(slotId(before.id, '')) && starts.some(start => startsLike(start, startsAt))
  )
  return made.flatMap(({ id, startsAt, state }) => [
    d
      .update(sessions)
      .set({
        endsAt: sql`${sessions.startsAt} + ${seconds}`,
        ...bumpIcsSequence,
        updatedAt: sql`(unixepoch())`
      })
      .where(eq(sessions.id, id)),
    ...(state === 'CANCELLED'
      ? []
      : [
          rearmStatement(d, [
            {
              id: `session.project:${id}`,
              kind: 'session.project',
              payload: { sessionId: id },
              runAt: nowUnix
            },
            assumeJob(id, startsAt + seconds)
          ])
        ])
  ])
}

/**
 * A new usual place, on the sessions still to come whose place nobody has said.
 * Their events and calendars follow, and nobody is messaged.
 */
async function newUsualPlace(
  env: Env,
  before: typeof schema.campaigns.$inferSelect,
  after: typeof schema.campaigns.$inferSelect
) {
  const was = placeholderLocation(before)
  const location = placeholderLocation(after)
  if (was === location) return []
  const { sessions } = schema
  const now = Math.floor(Date.now() / 1000)
  const d = db(env)
  const unsaid = and(
    eq(sessions.campaignId, before.id),
    gt(sessions.startsAt, now),
    ne(sessions.state, 'PLAYED'),
    isNull(sessions.locationType),
    // Cleared on a calendar it has none, and one made before its campaign moved to a voice channel still has the stand-in: nobody chose either.
    or(
      isNull(sessions.location),
      inArray(sessions.location, [PLACEHOLDER_LOCATION, was ?? PLACEHOLDER_LOCATION])
    )
  )
  const ahead = await d
    .select({ id: sessions.id, state: sessions.state })
    .from(sessions)
    .where(unsaid)
    .all()
  return [
    d
      .update(sessions)
      .set({ location, ...bumpIcsSequence, updatedAt: sql`(unixepoch())` })
      .where(unsaid),
    // Nothing of one called off is on a calendar to follow.
    ...ahead
      .filter(({ state }) => state !== 'CANCELLED')
      .map(({ id }) =>
        rearmStatement(d, [
          {
            id: `session.project:${id}`,
            kind: 'session.project',
            payload: { sessionId: id },
            runAt: now
          }
        ])
      )
  ]
}

/**
 * The number a new cadence's anchor needs for the first evening still to come
 * that no regular session holds (`heldTimes`) to be one past every number used: a
 * special there may yet be called off, and its evening made after all; or nothing when none has been. Called-off sessions count: a
 * number the cadence once made is an id already used (`materialiseHorizon`).
 * Nothing too when its own first number has already counted past them all, as
 * from an anchor long ago.
 */
async function numberCarriedOn(
  env: Env,
  campaign: typeof schema.campaigns.$inferSelect,
  anchor: number,
  intervalWeeks: number
): Promise<number | undefined> {
  const used = await db(env)
    .select({ highest: max(schema.sessions.number) })
    .from(schema.sessions)
    .where(eq(schema.sessions.campaignId, campaign.id))
    .get()
  const highest = used?.highest ?? null
  if (highest === null) return undefined
  const now = new Date()
  const held = (await heldTimes(env, campaign.id, now)).filter(one => one.regular)
  const next = occurrencesFrom({
    anchor,
    intervalWeeks,
    // Zero, so an evening's number is how many intervals it is past the anchor.
    firstSessionNumber: 0,
    from: Math.floor(now.getTime() / 1000),
    count: held.length + 1,
    timezone: await campaignZone(env, campaign),
    durationMinutes: await usualMinutes(env, campaign)
  }).find(evening => !isHeld(held, evening))
  if (!next || campaign.firstSessionNumber + next.number > highest) return undefined
  return highest + 1 - next.number
}

/**
 * A field left `undefined` is one this request said nothing about, and it is
 * left exactly as it was. That distinction is the whole point of `PATCH`: the
 * console's campaign form sends what its page holds, and a partial edit must not
 * blank the ids somebody pasted in on a different page.
 */
const WRITABLE = [
  'name',
  'kind',
  'gameId',
  'discordChannelId',
  'discordRoleId',
  'discordVoiceChannelId',
  'colour',
  'locationType',
  'usualPlace',
  'recurrenceAnchor',
  'intervalWeeks',
  'durationMinutes',
  'timezone',
  'quorum',
  'capacity',
  'maxSessions',
  'firstSessionNumber',
  'autoResolvePolls',
  'staging',
  'dayOfHour',
  'playerDms',
  'acceptingSignups'
] as const

type CampaignColumns = Partial<typeof schema.campaigns.$inferInsert>

function columns(input: Partial<CampaignInput>): CampaignColumns {
  const out: CampaignColumns = {}
  for (const field of WRITABLE) {
    if (input[field] === undefined) continue
    // The console sends a checkbox; the column is an integer, like every other
    // boolean in this schema.
    ;(out as Record<string, unknown>)[field] =
      field === 'autoResolvePolls' ||
      field === 'staging' ||
      field === 'playerDms' ||
      field === 'acceptingSignups'
        ? input[field]
          ? 1
          : 0
        : input[field]
  }
  if (typeof out.usualPlace === 'string') out.usualPlace = out.usualPlace.trim() || null
  return out
}

function pick(row: Record<string, unknown>, fields: string[]): Record<string, unknown> {
  return Object.fromEntries(fields.map(field => [field, row[field]]))
}
