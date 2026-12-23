import { and, eq, gt, inArray, isNotNull, isNull, or, sql, type SQLWrapper } from 'drizzle-orm'
import type { PersonId } from '../people.ts'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { unreadNews } from '../db/news-table.ts'
import { campaignZone } from './clock.ts'
import { APPLY_JOB } from '../polls/apply-job.ts'
import { lockSession } from '../sessions/lifecycle.ts'
import { usualMinutes } from '../sessions/add.ts'
import { heldTimes, isHeld } from './materialise.ts'
import { occurrencesFrom } from './recurrence.ts'

/** What a table starting (`transition`) owes the sessions its GM added before it did. */

/**
 * Where the slot starts counting, for a table whose GM added a Session 0: the
 * first evening still to come that no session has. Whatever went by while the
 * table formed was never one of its numbers, and nor is an evening a Session 0
 * has as the table starts: called off or moved later, even by a poll already
 * open, it stays off, as a regular one does (`heldTimes`), rather than renumber
 * sessions already on calendars or start them at number two. An anchor from before the table was made here is a game already under way
 * elsewhere, and keeps its count.
 */
export async function firstFreeEvening(
  env: Env,
  campaign: typeof schema.campaigns.$inferSelect
): Promise<number | undefined> {
  const { recurrenceAnchor: anchor, intervalWeeks } = campaign
  if (anchor === null || intervalWeeks === null || anchor < campaign.createdAt) return undefined
  const { sessions } = schema
  const added = await db(env)
    .select({ number: sessions.number, state: sessions.state })
    .from(sessions)
    .where(eq(sessions.campaignId, campaign.id))
    .all()
  if (!added.some(row => row.number === null && row.state !== 'CANCELLED')) return undefined
  if (added.some(row => row.number !== null)) return undefined
  const now = new Date()
  const held = await heldTimes(env, campaign.id, now)
  const evenings = occurrencesFrom({
    anchor,
    intervalWeeks,
    firstSessionNumber: campaign.firstSessionNumber,
    timezone: await campaignZone(env, campaign),
    durationMinutes: await usualMinutes(env, campaign),
    from: Math.max(anchor, Math.floor(now.getTime() / 1000)),
    // A session can run into two evenings at most, so this reaches past them all.
    count: held.length * 2 + 1
  })
  return evenings.find(evening => !isHeld(held, evening))?.startsAt
}

/**
 * Drops the answers of whoever has no place here any more: once the roster is
 * written as a table starts, since a running one counts its guests' answers
 * too, or those of the one `person` who came off its roster.
 *
 * `ahead` leaves alone a session already under way or played, and what moved it
 * there: they came to it, or didn't.
 */
export function dropLostAnswers(
  env: Env,
  campaignId: string,
  person?: PersonId,
  { ahead = false }: { ahead?: boolean } = {}
) {
  const d = db(env)
  const { attendance, campaignMembers, datePolls, pollDates, pollResponses, sessions } = schema
  const roster = d
    .select({ userId: campaignMembers.userId })
    .from(campaignMembers)
    .where(eq(campaignMembers.campaignId, campaignId))
  const lost = (who: SQLWrapper) =>
    and(sql`${who} NOT IN ${roster}`, person === undefined ? undefined : sql`${who} = ${person}`)
  const toCome = d
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.campaignId, campaignId),
        gt(ahead ? sessions.startsAt : sessions.endsAt, sql`unixepoch()`)
      )
    )
  // One still open, for a session or the campaign's first day, or one that moved a session.
  const moves = and(
    eq(datePolls.campaignId, campaignId),
    or(
      eq(datePolls.status, 'open'),
      and(
        isNotNull(datePolls.targetSessionId),
        ahead
          ? or(
              inArray(datePolls.targetSessionId, toCome),
              // Decided, and about to move it (`isMoving`).
              sql`EXISTS (SELECT 1 FROM jobs j WHERE j.id = ${`${APPLY_JOB}:`} || ${datePolls.id}
                AND j.state IN ('pending', 'claimed'))`
            )
          : undefined
      )
    )
  )
  const moving = d
    .select({ id: pollDates.id })
    .from(pollDates)
    .innerJoin(datePolls, eq(datePolls.id, pollDates.pollId))
    .where(moves)
  return [
    d.delete(attendance).where(and(inArray(attendance.sessionId, toCome), lost(attendance.userId))),
    // Back later, they see how it stands then.
    d.delete(unreadNews).where(and(inArray(unreadNews.sessionId, toCome), lost(unreadNews.userId))),
    d
      .delete(pollResponses)
      .where(and(inArray(pollResponses.pollDateId, moving), lost(pollResponses.userId))),
    // Nor is a poll they opened theirs to decide (`mayCanonise`).
    d
      .update(datePolls)
      .set({ openedBy: null })
      .where(and(moves, lost(datePolls.openedBy)))
  ] as const
}

/**
 * Reads each session still to come again under the running table's rule: an
 * "I can't make it" that was one answer among many while the table formed now
 * puts the session on hold, and its GM is asked (`SessionLock.settle`). One
 * already under way is on, whatever anybody answered before it, so it locks.
 *
 * Somebody made a ghost, brought back or taken off changes whose answers count,
 * so that reads the ones ahead again too (`underWay: 'leave'`: a session its GM
 * never answered for doesn't go on because of it). What was asked for is done whatever happens
 * here, so a failure is only logged: the next answer or Refresh settles the
 * session again.
 */
export async function settleUpcoming(
  env: Env,
  campaignId: string,
  underWay: 'lock' | 'leave' = 'lock'
): Promise<void> {
  const { sessions } = schema
  const failed = (error: unknown) =>
    console.error('settling a table’s sessions again', campaignId, error)
  const ahead = await db(env)
    .select({ id: sessions.id, startsAt: sessions.startsAt })
    .from(sessions)
    .where(
      and(
        eq(sessions.campaignId, campaignId),
        gt(sessions.endsAt, sql`unixepoch()`),
        inArray(sessions.state, ['SCHEDULED', 'CONFIRMED', 'JEOPARDY']),
        // Nothing goes ahead while a table is on a break: settled as it is taken up again.
        sql`EXISTS (SELECT 1 FROM campaigns c WHERE c.id = ${campaignId} AND c.state <> 'HIATUS')`
      )
    )
    .all()
    .catch((error: unknown) => {
      failed(error)
      return []
    })
  for (const { id, startsAt } of ahead) {
    try {
      // On its way to another date, where neither a veto of this one nor a lock should follow.
      if (await isMoving(env, id)) continue
      if (startsAt * 1000 <= Date.now()) {
        if (underWay === 'lock') await lockSession(env, id)
      } else await env.SESSION_LOCK.get(env.SESSION_LOCK.idFromName(id)).readIntents(id)
    } catch (error) {
      failed(error)
    }
  }
}

/**
 * Whether a date poll is moving it: still taking answers, or decided and about
 * to be applied. One that lapsed no longer stops a session under way locking.
 * One still to come waits for its GM to apply that poll, as every session does
 * (`SessionLock`), and is settled then (`settleUnmoved`).
 */
async function isMoving(env: Env, sessionId: string): Promise<boolean> {
  const { datePolls, jobs } = schema
  const moving = await db(env)
    .select({ id: datePolls.id })
    .from(datePolls)
    .leftJoin(jobs, eq(jobs.id, sql`${`${APPLY_JOB}:`} || ${datePolls.id}`))
    .where(
      and(
        eq(datePolls.targetSessionId, sessionId),
        or(
          and(
            eq(datePolls.status, 'open'),
            or(isNull(datePolls.closesAt), gt(datePolls.closesAt, sql`unixepoch()`))
          ),
          inArray(jobs.state, ['pending', 'claimed'])
        )
      )
    )
    .get()
  return moving !== undefined
}
