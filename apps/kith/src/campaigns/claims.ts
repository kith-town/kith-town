import type { PersonId } from '../people.ts'
import { and, asc, eq, inArray, not, sql, type SQL } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { chunks } from '../db/chunks.ts'
import { db, schema } from '../db/index.ts'
import { FIRST_CIRCLE_ID } from '../db/schema.ts'
import { rearm } from '../jobs/arm.ts'
import { placeJob } from '../jobs/place.ts'
import { seatedOnSites } from './seat-asks.ts'

/** Asks Discord again about a signup it couldn't vouch for at the time. */
export const CHECK_JOB = 'server-request.check'

/**
 * Who has a place at a table that hasn't started: everybody signed up In.
 *
 * They are its players for anything held before it starts, which is a Session 0
 * its GM added by hand (`src/sessions/add.ts`), and its roster the moment it
 * does (`transition`). Somebody waitlisted isn't one of them, and nor is
 * somebody still waiting to be let into the server, or turned away: a roster
 * member who can't see Discord would count as "in" every week under the
 * unanimous rule. One who signed up after being turned away was in the server by
 * then, or `atTheDoor` would have refused them, unless Discord couldn't say and
 * that is still to be checked. The door is the campaign's circle's (one with no
 * circle is the first's), and somebody without Discord never waits at it.
 */
export function hasPlace(): SQL | undefined {
  const { signups, serverRequests, users } = schema
  return and(
    eq(signups.targetType, 'campaign_forming'),
    eq(signups.state, 'in'),
    sql`NOT EXISTS (SELECT 1 FROM ${serverRequests} WHERE ${atTheirDoor()}
        AND ${serverRequests.state} = 'pending' AND EXISTS (SELECT 1 FROM ${users}
          WHERE ${users.id} = ${signups.userId} AND ${users.discordId} IS NOT NULL))`,
    not(turnedAway())
  )
}

/**
 * Who counts as signed up to a table still forming: everybody its GM has put on its roster
 * as a player, whatever their own signup says or without one, and everybody signed up In who
 * isn't on it (Jrvs, 2026-12-22: having the role is signing up). A GM or a ghost holds no
 * player's seat. `seatedCount` in `forming-signup.ts` is the same count in SQL.
 */
export function signedUpTo(
  roster: { userId: PersonId; role: 'gm' | 'player'; ghost: number }[],
  claims: { userId: PersonId; state: string }[]
): Set<PersonId> {
  const onRoster = new Set(roster.map(seat => seat.userId))
  return new Set([
    ...roster.filter(seat => seat.role === 'player' && seat.ghost === 0).map(seat => seat.userId),
    ...claims
      .filter(claim => claim.state === 'in' && !onRoster.has(claim.userId))
      .map(claim => claim.userId)
  ])
}

/** The request a signup waits on, at the server's door of its campaign's circle. */
function atTheirDoor(): SQL {
  const { signups, serverRequests, campaigns } = schema
  return sql`${serverRequests.userId} = ${signups.userId}
    AND ${serverRequests.circleId} = (SELECT coalesce(c.circle_id, ${FIRST_CIRCLE_ID}) FROM ${campaigns} c WHERE c.id = ${signups.targetId})`
}

/** A signup, In or waitlisted, of somebody told "Not this time" since (`hasPlace` says when that counts). */
export function turnedAway(): SQL {
  const { signups, serverRequests, jobs } = schema
  return sql`EXISTS (SELECT 1 FROM ${serverRequests} WHERE ${atTheirDoor()}
    AND ${serverRequests.state} = 'declined' AND (
      ${signups.updatedAt} <= coalesce(${serverRequests.decidedAt}, ${signups.updatedAt})
      OR EXISTS (SELECT 1 FROM ${jobs} WHERE ${jobs.kind} = ${CHECK_JOB} AND ${jobs.state} <> 'done'
        AND json_extract(${jobs.payload}, '$.userId') = ${signups.userId}
        AND json_extract(${jobs.payload}, '$.circleId') = ${serverRequests.circleId})))`
}

/**
 * The places at those of these tables still forming, in the order they were
 * taken, but for anybody on the table's roster already: the roster says who they
 * are there, its GM or a ghost.
 */
export async function placesAt(env: Env, campaignIds: string[]) {
  const places = []
  for (const ids of chunks([...new Set(campaignIds)])) {
    places.push(...(await formingPlaces(env, inArray(schema.campaigns.id, ids))))
  }
  return places
}

/** The tables still forming where this person has a place and isn't on the roster. */
export function placesOf(env: Env, userId: PersonId) {
  return formingPlaces(env, eq(schema.signups.userId, userId))
}

function formingPlaces(env: Env, which: SQL) {
  return db(env)
    .select({
      campaignId: schema.campaigns.id,
      staging: schema.campaigns.staging,
      userId: schema.signups.userId,
      characterName: schema.signups.characterName,
      botDms: schema.users.botDms,
      dmState: schema.users.dmState,
      offAt: schema.users.offAt
    })
    .from(schema.signups)
    .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.signups.targetId))
    .innerJoin(schema.users, eq(schema.users.id, schema.signups.userId))
    .where(
      and(
        eq(schema.campaigns.state, 'FORMING'),
        hasPlace(),
        sql`NOT EXISTS (SELECT 1 FROM ${schema.campaignMembers}
          WHERE ${schema.campaignMembers.campaignId} = ${schema.signups.targetId}
            AND ${schema.campaignMembers.userId} = ${schema.signups.userId})`,
        which
      )
    )
    .orderBy(asc(schema.signups.createdAt), asc(schema.signups.userId))
    .all()
}

/** Whether they are on this campaign's own roster, as its GM or a player. */
export async function isOnRoster(env: Env, campaignId: string, userId: PersonId): Promise<boolean> {
  const { campaignMembers } = schema
  const member = await db(env)
    .select({ userId: campaignMembers.userId })
    .from(campaignMembers)
    .where(and(eq(campaignMembers.campaignId, campaignId), eq(campaignMembers.userId, userId)))
    .get()
  return member !== undefined
}

/** Whether they are at this table: on its roster, or with a place while it forms. */
export async function isAtTable(env: Env, campaignId: string, userId: PersonId): Promise<boolean> {
  if (await isOnRoster(env, campaignId, userId)) return true
  return (await placesOf(env, userId)).some(place => place.campaignId === campaignId)
}

/**
 * Whether its linked game sites may seat them because of their place here: they are at
 * the table, or were asked to while they were (somebody signed up while Discord couldn't
 * say whether they are in the server counts until it can). One held at its door from the
 * start never counted: whatever seat they have on a site is that site's own.
 */
export const toldOnSites = async (env: Env, campaignId: string, userId: PersonId) =>
  (await isAtTable(env, campaignId, userId)) || (await seatedOnSites(env, campaignId, userId))

/**
 * Whether the table is still forming and they have no place at it. Its posts
 * reach the waitlist too, but only a place answers for its Session 0.
 */
export async function isWithoutPlace(
  env: Env,
  campaign: { id: string; state: string } | null,
  userId: PersonId
): Promise<boolean> {
  return campaign?.state === 'FORMING' && !(await isAtTable(env, campaign.id, userId))
}

/** What somebody without one is told. */
export const NO_PLACE = 'That is for the people in that campaign.'

/** What somebody on the roster is told: a signup of theirs would use up a player's seat. */
export const ON_ROSTER =
  'You’re already on this campaign’s roster, so there’s nothing to sign up for.'

/** What a ghost is told: their answer would count for nothing. */
export const NOT_PLAYING = 'You’re not down to play at the moment. Tell your GM if that’s wrong.'

/** Whether they keep a seat at this table without playing (`ghosts.ts`). */
export async function isGhostAt(env: Env, campaignId: string, userId: PersonId): Promise<boolean> {
  const { campaignMembers } = schema
  const row = await db(env)
    .select({ ghost: campaignMembers.ghost })
    .from(campaignMembers)
    .where(and(eq(campaignMembers.campaignId, campaignId), eq(campaignMembers.userId, userId)))
    .get()
  return row?.ghost === 1
}

/**
 * Discord has said somebody turned away here is in the server after all, so
 * what they hold here counts from now (`hasPlace`), as if signed up again.
 */
export async function vouchFor(env: Env, userId: PersonId, circleId: string): Promise<void> {
  const { signups, campaigns } = schema
  const d = db(env)
  const held = await d
    .select({ campaignId: signups.targetId })
    .from(signups)
    .where(
      and(
        eq(signups.userId, userId),
        eq(signups.targetType, 'campaign_forming'),
        eq(signups.state, 'in'),
        // Only what did not count before: a place that did is no news to a linked game site.
        not(hasPlace()!),
        sql`${signups.targetId} IN (SELECT id FROM ${campaigns}
          WHERE coalesce(${campaigns.circleId}, ${FIRST_CIRCLE_ID}) = ${circleId})`
      )
    )
    .all()
  if (held.length === 0) return
  const ids = held.map(({ campaignId }) => campaignId)
  await d
    .update(signups)
    .set({ updatedAt: sql`(unixepoch())` })
    .where(
      and(
        eq(signups.userId, userId),
        eq(signups.targetType, 'campaign_forming'),
        inArray(signups.targetId, ids)
      )
    )
  await rearm(
    d,
    ids.map(id => placeJob(userId, id, 'counted'))
  )
}
