import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm'
import { assumeJob } from '../attendance/assume.ts'
import { dayOfClock, dayOfJob } from '../attendance/day-of.ts'
import { postNoticeOnce } from '../attendance/notice.ts'
import { quorumOf } from '../attendance/quorum.ts'
import { attendanceRows } from '../attendance/rows.ts'
import { restoredSessionNotice } from '../attendance/standing-notices.ts'
import { enforceEventCap } from '../campaigns/event-cap.ts'
import { SESSION_CANCELLED, SESSION_RESTORED } from '../db/audit.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import { bumpIcsSequence } from '../ics/sequence.ts'
import { rearmStatement } from '../jobs/arm.ts'
import { NotYet } from '../jobs/not-yet.ts'
import { newDayUnsent, newsStatement } from '../notify/news-job.ts'
import type { PersonId } from '../people.ts'
import { RESCHEDULE_JOB, STILL_TO_OPEN } from '../polls/reschedule.ts'
import { find } from '../projection/publications.ts'
import { isProjectable, isResting, loadProjectionTarget } from '../projection/target.ts'
import { isTaken, nextNumber, unlessOverlapping } from './add.ts'
import { aboutToMove } from './play-without.ts'
import { owedSince, REGULAR_MOVED_JOB, regularMovesOwed, type RegularMove } from './changed-news.ts'
import { withdrawGmAsk } from './gm-call.ts'
import { CANCELLED_NOTICE_JOB, cancelledNoticeRef } from './lifecycle.ts'
import { unreadStatements } from './unread-news.ts'
import {
  dropOnNotices,
  GOES_AHEAD_JOB,
  onNoticesWaiting,
  RESTORED_NOTICE_JOB
} from './on-notices.ts'

/**
 * "Put it back on": a session called off by mistake, or too soon.
 *
 * The same session, with its place and what everybody said about it, so nobody
 * answers twice. Its calendar entries and reminders came down with it and are
 * made again. The table is told, if it was told it was off; and calling it off
 * again later is news again.
 *
 * It is on: whoever is still out, and would hold it up, is excused, as when the GM plays without them,
 * so the table isn't told it's back only for it to go on hold. One that was
 * locked or confirmed comes back so. One added in its place since keeps its number, and
 * this one takes the next; at the same time as another, it can't come back.
 */
export type RestoreOutcome =
  | 'restored'
  | 'already'
  | 'too-late'
  | 'not-running'
  | 'moving'
  | 'clash'
  | 'number-taken'
  | 'no-session'

/** Called off, still to come, and its campaign goes on. */
export async function mayRestore(env: Env, sessionId: string): Promise<boolean> {
  const target = await loadProjectionTarget(env, sessionId)
  return (
    target?.session.state === 'CANCELLED' &&
    target.session.startsAt > Date.now() / 1000 &&
    isProjectable(target)
  )
}

/** Run inside the session's lock (`SessionLock.restore`), so two at once are one. */
export async function restoreSession(
  env: Env,
  sessionId: string,
  actorId: PersonId
): Promise<RestoreOutcome> {
  const target = await loadProjectionTarget(env, sessionId)
  if (!target?.campaign) return 'no-session'
  const { session, campaign } = target
  const { startsAt, endsAt, number } = session
  if (session.state === 'PLAYED') return 'too-late'
  if (session.state !== 'CANCELLED') return 'already'
  const now = Math.floor(Date.now() / 1000)
  if (startsAt <= now) return 'too-late'
  if (!isProjectable(target)) return 'not-running'
  // A poll had picked its new date before it was called off, and nothing has dropped that yet.
  if (await aboutToMove(env, session)) return 'moving'

  const d = db(env)
  const { attendance, auditLog, calendarLinks, jobs, sessions } = schema
  // A regular evening's number is its own, and the next ones belong to the evenings after it.
  const regular = campaign.recurrenceAnchor !== null && campaign.intervalWeeks !== null
  if (regular && number !== null) {
    const taken = await d
      .select({ id: sessions.id })
      .from(sessions)
      .where(
        and(
          eq(sessions.campaignId, campaign.id),
          eq(sessions.number, number),
          ne(sessions.state, 'CANCELLED')
        )
      )
      .get()
    if (taken) return 'number-taken'
  }
  const { rule, vetoes } = quorumOf(target, await attendanceRows(env, sessionId))
  const { before, move, posted } = await calledOff(env, sessionId)
  const after =
    before === 'LOCKED' || before === 'CONFIRMED'
      ? before
      : rule === 'unanimous' && vetoes.length > 0
        ? 'CONFIRMED'
        : 'SCHEDULED'
  // Told, or being told right now by a drain that has read it as off.
  const telling = await d
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.id, `${CANCELLED_NOTICE_JOB}:${sessionId}`), eq(jobs.state, 'claimed')))
    .get()
  const owed = (await onNoticesWaiting(d, sessionId)).map(job => job.kind)
  // Or told so before, with the word that it's back on still to go out: this one says it.
  const told =
    telling ??
    (await find(env, await cancelledNoticeRef(env, sessionId))) ??
    owed.includes(RESTORED_NOTICE_JOB)
  // Never told it was off, but still to hear that it goes ahead without somebody.
  const says = told ? RESTORED_NOTICE_JOB : owed[0]
  // Moved just before it was called off, which cleared who was out: that change's notice says so.
  const cleared = move?.cleared || (await owedSince(d, sessionId))?.cleared
  // Nor that it had moved with its regular day: the news of that left it out while it was off.
  const lost =
    move !== undefined &&
    move.startsAt === startsAt &&
    !(await regularMovesOwed(d, campaign.id, ['pending'])).has(sessionId)
  // Told it was off, the table heard of the move in the same breath. Those on email may not have.
  const post = lost && !posted && !told
  const mail = lost && !move.mailed && !(await newDayUnsent(d, campaign.id, session))
  const dayOf = (await dayOfClock(env, campaign))(startsAt)

  const unread = await unreadStatements(env, target, { actor: actorId })

  // Whoever held it up is excused, so somebody else's "out" is a new question.
  await withdrawGmAsk(env, sessionId, startsAt)
  // One batch: back on without its jobs, it would be a session nobody is told about.
  try {
    await d.batch([
      d
        .update(sessions)
        .set({
          state: after,
          endsAt: unlessOverlapping(campaign.id, startsAt, endsAt),
          ...(number === null || regular
            ? {}
            : {
                number: sql`CASE WHEN EXISTS (SELECT 1 FROM ${sessions} WHERE ${sessions.campaignId} = ${campaign.id} AND ${sessions.number} = ${number} AND ${sessions.state} <> 'CANCELLED') THEN ${nextNumber(campaign)} ELSE ${number} END`
              }),
          ...bumpIcsSequence,
          updatedAt: sql`(unixepoch())`
        })
        .where(and(eq(sessions.id, sessionId), eq(sessions.state, 'CANCELLED'))),
      d
        .update(attendance)
        .set({ excused: 1 })
        .where(
          and(
            eq(attendance.sessionId, sessionId),
            // A table still counting its yeses has nobody holding it up, and nobody to excuse.
            inArray(attendance.userId, rule === 'unanimous' ? vetoes : [])
          )
        ),
      // Written afresh even if it reads as it did before: the entry itself came down.
      d
        .update(calendarLinks)
        .set({ fingerprint: null })
        .where(eq(calendarLinks.sessionId, sessionId)),
      // A date poll asked for before it was called off: a new "out" asks its GM again.
      d
        .update(jobs)
        .set({ state: 'cancelled', claimedUntil: null, lastError: null })
        .where(and(eq(jobs.id, `${RESCHEDULE_JOB}:${sessionId}`), STILL_TO_OPEN)),
      // Not told it was off yet: then it never was, as far as the table knows.
      d
        .update(jobs)
        .set({ state: 'cancelled', claimedUntil: null, lastError: null })
        .where(and(eq(jobs.id, `${CANCELLED_NOTICE_JOB}:${sessionId}`), eq(jobs.state, 'pending'))),
      dropOnNotices(d, sessionId),
      rearmStatement(d, [
        {
          id: `session.project:${sessionId}`,
          kind: 'session.project',
          payload: { sessionId },
          runAt: now
        },
        dayOfJob(sessionId, dayOf),
        assumeJob(sessionId, endsAt),
        ...(post || mail
          ? [
              {
                id: `${REGULAR_MOVED_JOB}:${campaign.id}:${crypto.randomUUID()}`,
                kind: REGULAR_MOVED_JOB,
                payload: {
                  campaignId: campaign.id,
                  moves: [{ ...move, posted: !post, mailed: !mail }]
                },
                runAt: now
              }
            ]
          : []),
        ...(says
          ? [
              {
                id: `${says}:${sessionId}:${now}`,
                kind: says,
                payload: { sessionId, startsAt, at: now, ...(cleared ? { cleared } : {}) },
                runAt: now
              }
            ]
          : [])
      ]),
      ...unread,
      // By email to whoever an email told it was off, with Discord or without.
      ...(env.EMAIL
        ? [
            newsStatement(d, {
              what: 'back-on',
              sessionId,
              startsAt,
              at: now,
              ...(cleared ? { cleared } : {})
            })
          ]
        : []),
      d.insert(auditLog).values({
        id: crypto.randomUUID(),
        actorUserId: actorId,
        action: SESSION_RESTORED,
        targetType: 'session',
        targetId: sessionId,
        detail: { before: 'CANCELLED', after }
      })
    ])
  } catch (error) {
    if (isTaken(error)) return 'clash'
    throw error
  }

  await withdrawGmAsk(env, sessionId, startsAt)
  // It may be one of the next two again. The hourly tick does this too, so a failure only waits.
  await enforceEventCap(env, campaign.id, new Date()).catch((error: unknown) =>
    console.error('event cap after putting a session back on', campaign.id, error)
  )
  return 'restored'
}

/** How it stood when it was last called off. */
async function calledOff(env: Env, sessionId: string) {
  const { auditLog } = schema
  const off = await db(env)
    .select({ detail: auditLog.detail })
    .from(auditLog)
    .where(and(eq(auditLog.targetId, sessionId), eq(auditLog.action, SESSION_CANCELLED)))
    .orderBy(desc(auditLog.createdAt), desc(sql`rowid`))
    .limit(1)
    .get()
  return (off?.detail as { before?: string; move?: RegularMove; posted?: boolean } | null) ?? {}
}

/** The drain's half: tell the table where it was told it was off. */
export async function postRestored(
  env: Env,
  {
    sessionId,
    startsAt,
    at,
    cleared
  }: { sessionId?: string; startsAt?: number; at?: number; cleared?: boolean }
): Promise<void> {
  if (!sessionId || startsAt === undefined || at === undefined)
    throw new Error(`${RESTORED_NOTICE_JOB} doesn't say which session`)
  const target = await loadProjectionTarget(env, sessionId)
  if (!target || isResting(target)) return
  if (['CANCELLED', 'PLAYED'].includes(target.session.state)) return
  // Moved since, which the table hears of in its own words. Or begun, when it's no news.
  if (target.session.startsAt !== startsAt || startsAt <= Date.now() / 1000) return
  // On hold again since: nothing until its GM decides, or whoever is out comes after all.
  if (target.session.state === 'JEOPARDY') throw new NotYet(120, `${sessionId} is on hold`)
  await postNoticeOnce(env, target, `restored:${at}`, restoredSessionNotice(target, !cleared), {
    inChannel: true
  })
}
