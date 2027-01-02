import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm'
import { circleHour } from '../attendance/day-of.ts'
import { circleOf } from '../circles/index.ts'
import { ownCircle } from '../circles/own.ts'
import { gameWordsOf, putGameWords } from '../cms/game-words.ts'
import { namedInvites, playedAgain } from '../db/again-tables.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import { keptApart } from '../hub/kept-apart.ts'
import { type Person, personFrom } from '../hub/people.ts'
import { canAct } from '../hub/visibility.ts'
import { rearm, rearmStatements } from '../jobs/arm.ts'
import { placeJob } from '../jobs/place.ts'
import { newsStatement } from '../notify/news-job.ts'
import type { PersonId } from '../people.ts'
import type { Site } from '../sites/index.ts'
import { campaignZone } from './clock.ts'
import { notGhost } from './ghosts.ts'
import { joinAsPlayer, type Redeemed } from './invites.ts'
import { joinedAnyway } from './joined-anyway.ts'
import { lookForNobody } from './nobody-left.ts'
import { putMember } from './roster-write.ts'
import { createCampaign, InvalidCampaign } from './write.ts'

/**
 * Playing again with the same group: a concluded campaign's GM makes a new one with its settings,
 * and invites the others in it by name. Each says yes or not this time from their own Inbox, and nobody
 * is in it until they do.
 *
 * Its lines and veils stay with the old one and are asked for again: the GM is never told who added
 * one, so copying them would carry the wish of somebody who may not be in the new one.
 */

/** The DM for somebody invited by name, for whoever takes the bot's DMs. */
export const INVITED_JOB = 'campaign.invited'

const now = () => Math.floor(Date.now() / 1000)

/** Whether they are a GM of it, first or not: any of them may play again with the group. */
export async function isItsGm(env: Env, campaignId: string, userId: PersonId): Promise<boolean> {
  const seat = await db(env).query.campaignMembers.findFirst({
    columns: { role: true },
    where: (row, { and, eq }) => and(eq(row.campaignId, campaignId), eq(row.userId, userId))
  })
  return seat?.role === 'gm'
}

/** Who a concluded campaign's GM may invite to the next: everybody else in it they haven't blocked. */
export async function groupOf(
  env: Env,
  campaignId: string,
  asking: PersonId
): Promise<(Person & { gm: boolean })[]> {
  const { campaignMembers, users } = schema
  const rows = await db(env)
    .select({ user: users, role: campaignMembers.role })
    .from(campaignMembers)
    .innerJoin(users, eq(users.id, campaignMembers.userId))
    .where(
      and(
        eq(campaignMembers.campaignId, campaignId),
        ne(campaignMembers.userId, asking),
        notGhost,
        isNull(users.offAt),
        // Whom they blocked would never see it. Who blocked them is not theirs to know.
        sql`NOT EXISTS (SELECT 1 FROM blocks b
          WHERE b.user_id = ${asking} AND b.blocked_id = ${users.id})`
      )
    )
    .orderBy(asc(campaignMembers.joinedAt))
    .all()
  return rows.map(({ user, role }) => ({ ...personFrom(user), gm: role === 'gm' }))
}

/** The campaign this GM of a concluded one made to play again. Another GM's is theirs to speak of. */
export async function againOf(
  env: Env,
  fromId: string,
  madeBy: PersonId
): Promise<{ id: string; name: string } | null> {
  const { campaigns } = schema
  const row = await db(env)
    .select({ id: campaigns.id, name: campaigns.name })
    .from(playedAgain)
    .innerJoin(campaigns, eq(campaigns.id, playedAgain.campaignId))
    .where(and(eq(playedAgain.fromId, fromId), eq(playedAgain.madeBy, madeBy)))
    .get()
  return row ?? null
}

/** The campaign this one follows, for somebody who was in that one too; nobody else hears of it. */
export async function followsOf(
  env: Env,
  campaignId: string,
  userId: PersonId | undefined
): Promise<{ id: string; name: string } | null> {
  if (!userId) return null
  const { campaigns, campaignMembers } = schema
  const row = await db(env)
    .select({ id: campaigns.id, name: campaigns.name })
    .from(playedAgain)
    .innerJoin(campaigns, eq(campaigns.id, playedAgain.fromId))
    .innerJoin(
      campaignMembers,
      and(eq(campaignMembers.campaignId, campaigns.id), eq(campaignMembers.userId, userId))
    )
    .where(and(eq(playedAgain.campaignId, campaignId), isNull(campaigns.offAt)))
    .get()
  return row ?? null
}

/** The name of the next one: "The Ember Court 2", and after that "3". */
export function nextName(name: string): string {
  const numbered = /^(.*\S)\s+(\d{1,3})$/.exec(name)
  const [base, n] = numbered ? [numbered[1]!, Number(numbered[2]) + 1] : [name, 2]
  const end = ` ${n}`
  return `${base.slice(0, 100 - end.length).trimEnd()}${end}`
}

/** The game site a campaign is on, to make the next one there too. */
export async function siteOfCampaign(env: Env, campaignId: string): Promise<Site | null> {
  const row = await db(env)
    .select({ site: schema.siteLinks.site })
    .from(schema.siteLinks)
    .where(eq(schema.siteLinks.campaignId, campaignId))
    .get()
  return row?.site ?? null
}

/**
 * Make the next campaign of a concluded one, as its GM, and invite `people` of its group. Answers
 * its id; `already` with the one made before. Refuses a name as any new campaign does.
 */
export async function playAgain(
  env: Env,
  from: typeof schema.campaigns.$inferSelect,
  gm: PersonId,
  { name, people }: { name: string; people: readonly string[] }
): Promise<{ id: string; already: boolean }> {
  const before = await againOf(env, from.id, gm)
  if (before) return { id: before.id, already: true }

  // A circle they don't run is its own GM's to add campaigns to. Its channels stay with it.
  const same = await canAct(env, gm, { circleId: circleOf(from) })
  const voice = same ? from.discordVoiceChannelId : null
  const asked = new Set(people)
  const group = (await groupOf(env, from.id, gm)).filter(person => asked.has(person.id))
  const invited = group.map(person => person.id as PersonId)
  const invitedAt = now()
  const d = db(env)
  // All of it with the campaign, or none: one that invites nobody would hold its name for good.
  const withIt = (id: string) => [
    // One for each GM of it: pressed twice at once, the second makes none.
    d.insert(playedAgain).values({ fromId: from.id, madeBy: gm, campaignId: id }),
    // Who may see it, as it was.
    d
      .update(schema.campaigns)
      .set({ visibility: from.visibility })
      .where(eq(schema.campaigns.id, id)),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: gm,
      action: 'campaign.again',
      targetType: 'campaign',
      targetId: id,
      detail: { from: from.id, invited: invited.length }
    }),
    ...group.map(person =>
      d.insert(namedInvites).values({
        campaignId: id,
        userId: person.id as PersonId,
        role: person.gm ? 'gm' : 'player',
        invitedAt
      })
    ),
    ...rearmStatements(
      d,
      invited.map(userId => ({
        id: `${INVITED_JOB}:${id}:${userId}:${invitedAt}`,
        kind: INVITED_JOB,
        payload: { campaignId: id, userId },
        runAt: invitedAt
      }))
    ),
    ...(env.EMAIL
      ? invited.map(userId => newsStatement(d, { what: 'invited', campaignId: id, userId }))
      : [])
  ]
  let id: string
  try {
    id = await createCampaign(
      env,
      {
        name,
        discordChannelId: same ? from.discordChannelId : null,
        discordVoiceChannelId: voice,
        // Never the role: each campaign has its own.
        locationType: voice === null ? 'external' : from.locationType,
        usualPlace: from.usualPlace,
        durationMinutes: from.durationMinutes,
        // In another circle, what it had from the old one's would change.
        timezone: same ? from.timezone : await campaignZone(env, from),
        quorum: from.quorum,
        capacity: from.capacity,
        maxSessions: from.maxSessions,
        colour: from.colour,
        dayOfHour:
          same || from.dayOfHour !== null ? from.dayOfHour : await circleHour(env, circleOf(from)),
        playerDms: from.playerDms === 1,
        acceptingSignups: from.acceptingSignups === 1
      },
      gm,
      same ? circleOf(from) : await ownCircle(env, gm),
      { also: withIt, fit: true }
    )
  } catch (error) {
    // The other press has the name, or the place.
    const made = await againOf(env, from.id, gm)
    if (made) return { id: made.id, already: true }
    throw error
  }
  await nameGame(env, from, id, gm)
  return { id, already: false }
}

/** Made and invited whatever becomes of this: its GM can name its game in Settings. */
async function nameGame(env: Env, from: { id: string }, id: string, gm: PersonId): Promise<void> {
  try {
    const { system } = await gameWordsOf(env, from)
    const made = await db(env)
      .select()
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, id))
      .get()
    if (system && made) await putGameWords(env, made, { system }, gm)
  } catch (error) {
    console.error('game not named', id, error)
  }
}

/** Neither seated in it nor signed up for a seat: an invite is no news to anybody who is. */
const notIn = sql`NOT EXISTS (SELECT 1 FROM campaign_members m
    WHERE m.campaign_id = ${namedInvites.campaignId} AND m.user_id = ${namedInvites.userId})
  AND NOT EXISTS (SELECT 1 FROM signups s WHERE s.target_type = 'campaign_forming'
    AND s.target_id = ${namedInvites.campaignId} AND s.user_id = ${namedInvites.userId}
    AND s.state IN ('in', 'waitlisted'))`

export interface NamedInvite {
  campaignId: string
  name: string
  state: string
  circleId: string
  role: 'gm' | 'player'
  invitedAt: number
}

/**
 * The invites waiting on somebody. One a block stands in the way of is never shown, and its GM only
 * sees no answer: whose block it is, or that there is one, is nobody else's to know.
 */
export async function invitesOf(env: Env, userId: PersonId): Promise<NamedInvite[]> {
  const { campaigns } = schema
  const rows = await db(env)
    .select({
      campaignId: campaigns.id,
      name: campaigns.name,
      state: campaigns.state,
      circle: campaigns.circleId,
      role: namedInvites.role,
      invitedAt: namedInvites.invitedAt
    })
    .from(namedInvites)
    .innerJoin(campaigns, eq(campaigns.id, namedInvites.campaignId))
    .where(
      and(
        eq(namedInvites.userId, userId),
        isNull(namedInvites.declinedAt),
        ne(campaigns.state, 'CONCLUDED'),
        isNull(campaigns.offAt),
        notIn
      )
    )
    .all()
  if (rows.length === 0) return []
  const apart = await keptApart(env, userId)
  return rows
    .filter(row => !apart.has(row.campaignId))
    .map(({ circle, ...row }) => ({ ...row, circleId: circleOf({ circleId: circle }) }))
}

/** Who was invited to a campaign and isn't in it, for whoever runs it. */
export async function invitedTo(
  env: Env,
  campaignId: string
): Promise<{ person: Person; declined: boolean }[]> {
  const { users } = schema
  const rows = await db(env)
    .select({ user: users, declinedAt: namedInvites.declinedAt })
    .from(namedInvites)
    .innerJoin(users, eq(users.id, namedInvites.userId))
    .where(and(eq(namedInvites.campaignId, campaignId), notIn))
    .orderBy(asc(namedInvites.invitedAt), asc(users.username))
    .all()
  return rows.map(({ user, declinedAt }) => ({
    person: personFrom(user),
    declined: declinedAt !== null
  }))
}

/**
 * Their answer to an invite: a place in the campaign, or not this time. Undefined with none waiting.
 * Another GM of the old one is a GM of this one too, so they take no player's seat.
 */
export async function answerInvite(
  env: Env,
  campaignId: string,
  userId: PersonId,
  answer: 'join' | 'decline'
): Promise<Redeemed | 'declined' | undefined> {
  const invite = (await invitesOf(env, userId)).find(one => one.campaignId === campaignId)
  if (!invite) return undefined
  if (answer === 'decline') {
    await db(env)
      .update(namedInvites)
      .set({ declinedAt: now() })
      .where(and(eq(namedInvites.campaignId, campaignId), eq(namedInvites.userId, userId)))
    // Its GM may be gone, and it was waiting for this one.
    if (invite.role === 'gm') await lookForNobody(env, userId, [campaignId], 0).run()
    return 'declined'
  }
  if (invite.role === 'gm') {
    const from = await db(env)
      .select({ madeBy: playedAgain.madeBy })
      .from(playedAgain)
      .where(eq(playedAgain.campaignId, campaignId))
      .get()
    await putMember(env, campaignId, { userId, role: 'gm' }, from?.madeBy ?? userId)
    await joinedAnyway(env, campaignId, userId, 'in')
    // Its Discord server is theirs too, as a player's who joins. Its role is only ever a player's.
    await rearm(db(env), [placeJob(userId, campaignId)])
    return { ok: true, campaignId, outcome: 'seated' }
  }
  return joinAsPlayer(env, { campaignId, state: invite.state }, userId)
}
