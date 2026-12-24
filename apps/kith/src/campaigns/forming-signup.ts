import type { PersonId } from '../people.ts'
import { and, eq, gt, inArray, isNotNull, notExists, or, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { type Db, db, schema } from '../db/index.ts'
import { unreadNews } from '../db/news-table.ts'
import { circleOf } from '../circles/index.ts'
import { inviteJob } from '../jobs/invite.ts'
import { rearmStatement } from '../jobs/arm.ts'
import { placeJob, placeJobsOf } from '../jobs/place.ts'
import { toldOnSites } from './claims.ts'
import { asksForSeat } from './seat-asks.ts'
import { takesSql } from './seats-taken.ts'
import { backOnIt, comesOff } from './seat-record.ts'

/**
 * Taking a seat at a campaign that is still forming, from the site.
 *
 * The same shape as a game day's claim (`src/game-days/signups.ts`): the seat
 * or the queue is decided by SQLite inside the INSERT, so two people pressing
 * for the last seat cannot both get it. A campaign with no capacity seats
 * everyone. `accepted()` in `lifecycle.ts` takes only `in` when the campaign
 * starts, so the waitlist stays a queue.
 */
const TARGET = 'campaign_forming'

export type FormingOutcome =
  | 'seated'
  | 'waitlisted'
  | 'interested'
  | 'unchanged'
  | 'withdrawn'
  | 'not-claimed'
  | 'not-forming'
  | 'no-such-campaign'

export async function joinForming(
  env: Env,
  campaignId: string,
  userId: PersonId,
  prefer: 'seat' | 'waitlist' | 'interested' = 'seat',
  /** Not when they only opened their page on a game site that seats them. */
  asked = true
): Promise<FormingOutcome> {
  const campaign = await formingCampaign(env, campaignId)
  if (!campaign) return 'no-such-campaign'
  if (campaign.state !== 'FORMING') return 'not-forming'

  const existing = await claimOf(env, campaignId, userId)
  if (existing && existing.state !== 'out') return 'unchanged'

  // Interested holds no seat, so it is never promoted and never counted, and
  // `accepted()` in lifecycle.ts leaves it off the roster when the game starts.
  const state =
    prefer === 'interested'
      ? sql`'interested'`
      : prefer === 'waitlist' && campaign.capacity !== null
        ? sql`'waitlisted'`
        : seatOrQueue(campaignId, campaign.capacity)

  const d = db(env)
  const signedUp = d
    .insert(schema.signups)
    .values({
      targetType: TARGET,
      targetId: campaignId,
      userId,
      state,
      position: nextPosition(campaignId)
    })
    .onConflictDoUpdate({
      target: [schema.signups.targetType, schema.signups.targetId, schema.signups.userId],
      // Only a withdrawal is moved; coming back joins the back of the queue.
      set: {
        state: sql`CASE WHEN ${schema.signups.state} = 'out' THEN excluded.state ELSE ${schema.signups.state} END`,
        // Signed up afresh, they say afresh who they play.
        characterName: sql`CASE WHEN ${schema.signups.state} <> 'out' THEN ${schema.signups.characterName} END`,
        characterSheetUrl: sql`CASE WHEN ${schema.signups.state} <> 'out' THEN ${schema.signups.characterSheetUrl} END`,
        characterSetAt: sql`CASE WHEN ${schema.signups.state} <> 'out' THEN ${schema.signups.characterSetAt} END`,
        characterSite: sql`CASE WHEN ${schema.signups.state} <> 'out' THEN ${schema.signups.characterSite} END`,
        position: sql`CASE WHEN ${schema.signups.state} = 'out' THEN excluded.position ELSE ${schema.signups.position} END`,
        updatedAt: sql`(unixepoch())`
      }
    })
  // Its player from now on, if it is a seat: on its linked game sites too.
  if (prefer === 'interested') await signedUp
  else
    await d.batch([
      signedUp,
      rearmStatement(d, [placeJob(userId, campaignId, 'counted')]),
      ...(asked ? [asksForSeat(d, campaignId, userId)] : []),
      ...(await backOnIt(env, d, campaignId, userId))
    ])

  const row = await claimOf(env, campaignId, userId)
  return row?.state === 'in' ? 'seated' : row?.state === 'interested' ? 'interested' : 'waitlisted'
}

/**
 * Giving the seat back. The row stays, holding `out`, so a re-claim lands
 * behind everyone who has arrived since. The first in the queue moves up. What
 * they said about a session still to come (a Session 0), or about a day to move
 * it to, goes with the seat, or they would count toward it with no way to take it back.
 *
 * `by` is whose doing it is, for the record that keeps them off (`takenOff`): null
 * when something else says so. Withdrawn Interest, theirs to change, leaves none.
 */
export async function leaveForming(
  env: Env,
  campaignId: string,
  userId: PersonId,
  by: { actor: PersonId; via?: string | undefined } | null = { actor: userId }
): Promise<FormingOutcome> {
  const campaign = await formingCampaign(env, campaignId)
  if (!campaign) return 'no-such-campaign'
  if (campaign.state !== 'FORMING') return 'not-forming'

  const existing = await claimOf(env, campaignId, userId)
  if (!existing || existing.state === 'out') return 'not-claimed'

  // Interest they withdraw is no leaving: a place they gave up before was told of then.
  const comesOffIt = existing.state !== 'interested' || by?.actor !== userId
  const told = comesOffIt && (await toldOnSites(env, campaignId, userId))
  const d = db(env)
  const recorded =
    by !== null && comesOffIt
      ? await comesOff(env, d, campaignId, userId, by, { signup: existing.state })
      : []
  const { attendance, campaignMembers, datePolls, pollDates, pollResponses, sessions } = schema
  // Its GM signed up too stays at the table, and so do their answers.
  const notSeated = notExists(
    d
      .select({ userId: campaignMembers.userId })
      .from(campaignMembers)
      .where(and(eq(campaignMembers.campaignId, campaignId), eq(campaignMembers.userId, userId)))
  )
  const toCome = d
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.campaignId, campaignId), gt(sessions.endsAt, sql`unixepoch()`)))
  // Closed ones too: one just decided is still to be applied (`carryOver`).
  // One moving a session, or one still looking for the campaign's first day.
  const moves = and(
    eq(datePolls.campaignId, campaignId),
    or(isNotNull(datePolls.targetSessionId), eq(datePolls.status, 'open'))
  )
  const moving = d
    .select({ id: pollDates.id })
    .from(pollDates)
    .innerJoin(datePolls, eq(datePolls.id, pollDates.pollId))
    .where(moves)
  await d.batch([
    d
      .update(schema.signups)
      .set({ state: 'out', updatedAt: sql`(unixepoch())` })
      .where(claimant(campaignId, userId)),
    d
      .delete(attendance)
      .where(and(eq(attendance.userId, userId), inArray(attendance.sessionId, toCome), notSeated)),
    d
      .delete(unreadNews)
      .where(and(eq(unreadNews.userId, userId), inArray(unreadNews.sessionId, toCome), notSeated)),
    // Nor is one they opened theirs to decide once the campaign starts (`mayCanonise`).
    d
      .update(datePolls)
      .set({ openedBy: null })
      .where(and(moves, eq(datePolls.openedBy, userId), notSeated)),
    d
      .delete(pollResponses)
      .where(
        and(eq(pollResponses.userId, userId), inArray(pollResponses.pollDateId, moving), notSeated)
      ),
    ...recorded,
    forgetPlace(d, campaignId, userId),
    // Off its linked game sites too, for one who had a seat.
    ...(told
      ? [rearmStatement(d, [placeJob(userId, campaignId, 'gaveUp')])]
      : // Out of the queue: an invite to the server goes if this was all they had there.
        existing.state === 'waitlisted'
        ? [rearmStatement(d, [inviteJob(userId, circleOf(campaign))])]
        : []),
    ...(existing.state === 'in' && campaign.capacity !== null ? nextInQueue(d, campaignId) : [])
  ])
  return 'withdrawn'
}

/** For the batch that takes somebody off: they are not to be told of a place they no longer have. */
export const forgetPlace = (d: Db, campaignId: string, userId: PersonId) =>
  d
    .delete(schema.joinRequests)
    .where(
      and(
        eq(schema.joinRequests.campaignId, campaignId),
        eq(schema.joinRequests.userId, userId),
        eq(schema.joinRequests.state, 'approved')
      )
    )

/**
 * A seat came free at a forming table, so one person comes off its queue, in arrival order,
 * and only if a seat is still free once this runs. Whoever is on the roster has theirs.
 */
export function nextInQueue(d: Db, campaignId: string) {
  return [
    d
      .update(schema.signups)
      .set({ state: 'in', updatedAt: sql`(unixepoch())` })
      .where(sql`${schema.signups.targetType} = ${TARGET}
        AND ${schema.signups.targetId} = ${campaignId} AND ${schema.signups.userId} = (
          SELECT s.user_id FROM ${schema.signups} s
           WHERE s.target_type = ${TARGET} AND s.target_id = ${campaignId} AND s.state = 'waitlisted'
             AND NOT EXISTS (SELECT 1 FROM campaign_members m
               WHERE m.campaign_id = s.target_id AND m.user_id = s.user_id)
           ORDER BY s.position ASC, s.created_at ASC LIMIT 1)
        AND EXISTS (SELECT 1 FROM campaigns
          WHERE id = ${campaignId} AND state = 'FORMING'
            AND ${seatedCount(campaignId)} < ${sql.raw(takesSql('campaigns.id'))})`),
    placeJobsOf(d, campaignId)
  ] as const
}

function formingCampaign(env: Env, campaignId: string) {
  return db(env)
    .select({
      state: schema.campaigns.state,
      capacity: sql<number | null>`${sql.raw(takesSql('campaigns.id'))}`,
      circleId: schema.campaigns.circleId
    })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .get()
}

function claimant(campaignId: string, userId: PersonId) {
  return and(
    eq(schema.signups.targetType, TARGET),
    eq(schema.signups.targetId, campaignId),
    eq(schema.signups.userId, userId)
  )
}

function claimOf(env: Env, campaignId: string, userId: PersonId) {
  return db(env).select().from(schema.signups).where(claimant(campaignId, userId)).get()
}

/** How many seats are taken, as `signedUpTo` counts them: its roster's players, and who is In besides. */
function seatedCount(campaignId: string) {
  return sql`((SELECT COUNT(*) FROM campaign_members m
     WHERE m.campaign_id = ${campaignId} AND m.role = 'player' AND m.ghost = 0)
    + (SELECT COUNT(*) FROM signups c
     WHERE c.target_type = ${TARGET} AND c.target_id = ${campaignId} AND c.state = 'in'
       AND NOT EXISTS (SELECT 1 FROM campaign_members m
         WHERE m.campaign_id = c.target_id AND m.user_id = c.user_id)))`
}

/** Whether every seat is taken, as somebody joining would find it: a campaign with no limit never is. */
export async function isFull(env: Env, campaignId: string): Promise<boolean> {
  const row = await db(env)
    .select({
      // Null, and so not full, for a campaign that takes any number.
      full: sql<number | null>`${seatedCount(campaignId)} >= ${sql.raw(takesSql('campaigns.id'))}`
    })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .get()
  return row?.full === 1
}

function seatOrQueue(campaignId: string, capacity: number | null) {
  if (capacity === null) return sql`'in'`
  return sql`(CASE WHEN ${seatedCount(campaignId)} < ${capacity} THEN 'in' ELSE 'waitlisted' END)`
}

function nextPosition(campaignId: string) {
  return sql`(SELECT COALESCE(MAX(${schema.signups.position}), 0) + 1 FROM ${schema.signups}
     WHERE ${schema.signups.targetType} = ${TARGET}
       AND ${schema.signups.targetId} = ${campaignId})`
}
