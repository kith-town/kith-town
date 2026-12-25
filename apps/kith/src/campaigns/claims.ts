import type { PersonId } from '../people.ts'
import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { chunks } from '../db/chunks.ts'
import { db, schema } from '../db/index.ts'
import { seatedOnSites } from './seat-asks.ts'

/**
 * Who has a place at a table that hasn't started: everybody signed up In, in its
 * Discord server or not.
 *
 * They are its players for anything held before it starts, which is a Session 0
 * its GM added by hand (`src/sessions/add.ts`), and its roster the moment it
 * does (`transition`). Somebody waitlisted isn't one of them, nor somebody whose ask to
 * join its GM hasn't answered (`join-requests.ts`), who has no signup yet.
 */
export function hasPlace(): SQL | undefined {
  const { signups } = schema
  return and(eq(signups.targetType, 'campaign_forming'), eq(signups.state, 'in'))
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
 * the table, or were asked to while they were.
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
export const NOT_PLAYING =
  'You’re marked as not playing in this campaign. If that’s wrong, tell your GM.'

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
