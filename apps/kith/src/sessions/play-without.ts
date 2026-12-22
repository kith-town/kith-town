import { and, eq, inArray, sql } from 'drizzle-orm'
import { attendanceRows } from '../attendance/rows.ts'
import { dayOfClock, dayOfJob } from '../attendance/day-of.ts'
import { postNoticeOnce } from '../attendance/notice.ts'
import { outKey } from '../attendance/out-key.ts'
import { quorumOf } from '../attendance/quorum.ts'
import { goesAheadNotice } from '../attendance/standing-notices.ts'
import { SESSION_PLAY_WITHOUT } from '../db/audit.ts'
import { db, schema } from '../db/index.ts'
import { refusedOn } from '../db/refused.ts'
import type { Env } from '../env.ts'
import { rearmStatement } from '../jobs/arm.ts'
import { NotYet } from '../jobs/not-yet.ts'
import { armNews } from '../notify/news-job.ts'
import type { PersonId } from '../people.ts'
import { APPLY_JOB } from '../polls/apply-job.ts'
import { closePollsFor } from '../polls/close-for.ts'
import { RESCHEDULE_JOB } from '../polls/reschedule.ts'
import { isResting, loadProjectionTarget } from '../projection/target.ts'
import { withdrawGmAsk } from './gm-call.ts'
import { dropOnNotices, GOES_AHEAD_JOB } from './on-notices.ts'

/**
 * "Play without them": somebody can't make it, and the GM plays anyway.
 *
 * Whoever is out is excused, for this date: their `out` stands, and holds
 * nothing up. The evening is on again, any poll or question about moving it is
 * over, and the table is told so, without a name. It isn't locked: somebody else
 * dropping out later is a new objection, and the GM is asked again.
 */
export type PlayOutcome =
  | 'playing'
  | 'nobody-out'
  /** The campaign counts who is in, so nobody out holds it up. */
  | 'counting'
  | 'out-changed'
  | 'locked'
  | 'moving'
  | 'too-late'
  | 'no-session'

/** Run inside the session's lock (`SessionLock.playWithout`), so an answer can't land halfway. */
export async function playWithout(
  env: Env,
  sessionId: string,
  actorId: PersonId,
  /** Who the GM was told is out (`outKey`). */
  out: string | undefined
): Promise<PlayOutcome> {
  const target = await loadProjectionTarget(env, sessionId)
  if (!target?.campaign) return 'no-session'
  const { state, startsAt } = target.session
  if (state === 'PLAYED' || state === 'CANCELLED') return 'too-late'
  if (state === 'LOCKED') return 'locked'
  // The table hears of a poll, or its new date, any moment now: nothing to say over it.
  if (await aboutToMove(env, target.session)) return 'moving'
  const { rule, vetoes, saidOut } = quorumOf(target, await attendanceRows(env, sessionId))
  if (rule !== 'unanimous') return 'counting'
  // Whoever was out is back in: only a date poll can still hold it, and this ends that.
  if (vetoes.length === 0 && state !== 'JEOPARDY') return 'nobody-out'
  if (vetoes.length > 0 && out !== outKey(vetoes)) return 'out-changed'

  const d = db(env)
  const now = Math.floor(Date.now() / 1000)
  const dayOf = (await dayOfClock(env, target.campaign))(startsAt)
  const { attendance, auditLog, jobs, sessions } = schema
  // Answered, so somebody else's "out" on this date is a new question. First, so
  // failing halfway leaves it on hold to answer again, never on with nobody to ask.
  await withdrawGmAsk(env, sessionId, startsAt)
  try {
    await d.batch([
      d
        .update(attendance)
        .set({ excused: 1 })
        .where(and(eq(attendance.sessionId, sessionId), inArray(attendance.userId, vetoes))),
      d
        .update(sessions)
        .set({
          state: 'CONFIRMED',
          // Locked, called off, moved or about to move since the read: the null takes the whole batch back.
          endsAt: sql`CASE WHEN ${sessions.state} IN ('SCHEDULED', 'CONFIRMED', 'JEOPARDY') AND ${sessions.startsAt} = ${startsAt} AND NOT EXISTS ${applying(d, target.session)} AND NOT EXISTS ${opening(d, sessionId)} THEN ${sessions.endsAt} ELSE NULL END`,
          updatedAt: sql`(unixepoch())`
        })
        .where(eq(sessions.id, sessionId)),
      ...closePollsFor(d, sessionId),
      // A new date asked for, and not looked for yet.
      d
        .update(jobs)
        .set({ state: 'cancelled', claimedUntil: null, lastError: null })
        .where(and(eq(jobs.id, `${RESCHEDULE_JOB}:${sessionId}`), eq(jobs.state, 'pending'))),
      // One still waiting to say it's on: this one says it.
      dropOnNotices(d, sessionId),
      d.insert(auditLog).values({
        id: crypto.randomUUID(),
        actorUserId: actorId,
        action: SESSION_PLAY_WITHOUT,
        targetType: 'session',
        targetId: sessionId,
        detail: { before: state, after: 'CONFIRMED', out: saidOut }
      }),
      rearmStatement(d, [
        // One that came round while it was on hold emailed nobody. What did go out isn't sent twice.
        ...(dayOf <= now ? [dayOfJob(sessionId, now)] : []),
        {
          // Its own for each decision: rearming the last one would keep what that one said.
          id: `${GOES_AHEAD_JOB}:${sessionId}:${now}`,
          kind: GOES_AHEAD_JOB,
          payload: { sessionId, startsAt, at: now },
          runAt: now
        }
      ])
    ])
  } catch (error) {
    if (!refusedOn(error, 'sessions.ends_at')) throw error
    const since = await loadProjectionTarget(env, sessionId)
    if (since?.session.state === 'LOCKED') return 'locked'
    return since?.session.state === 'CANCELLED' ? 'too-late' : 'moving'
  }
  // And after: an ask still going out read them as holding it up until now.
  await withdrawGmAsk(env, sessionId, startsAt)
  return 'playing'
}

/** The drain's half: tell the table, unless that has stopped being so. */
export async function postGoesAhead(
  env: Env,
  { sessionId, startsAt, at }: { sessionId?: string; startsAt?: number; at?: number },
  /** Its post is being tried again (`armNews`). */
  retried: boolean
): Promise<void> {
  if (!sessionId || startsAt === undefined || at === undefined)
    throw new Error(`${GOES_AHEAD_JOB} doesn't say which session`)
  const target = await loadProjectionTarget(env, sessionId)
  if (!target || isResting(target)) return
  if (['CANCELLED', 'PLAYED'].includes(target.session.state)) return
  // Moved, or begun: whoever was coming is there by now.
  if (target.session.startsAt !== startsAt || startsAt <= Date.now() / 1000) return
  // On hold again: said once that clears, or by the next time the GM plays anyway.
  if (target.session.state === 'JEOPARDY') throw new NotYet(120, `${sessionId} is on hold`)
  await armNews(env, { what: 'goes-ahead', sessionId, startsAt, at }, retried)
  // Once for each time it was decided: two people dropping out one after the other are two notices.
  await postNoticeOnce(env, target, `goes-ahead:${at}`, goesAheadNotice(target), {
    inChannel: true
  })
}

/** The move a decided date poll owes this session, while it is still to be made. */
export function applying(
  d: ReturnType<typeof db>,
  { id, startsAt, endsAt }: { id: string; startsAt: number; endsAt: number }
) {
  const { datePolls, jobs, pollDates } = schema
  return d
    .select({ id: jobs.id })
    .from(datePolls)
    .innerJoin(jobs, eq(jobs.id, sql`${`${APPLY_JOB}:`} || ${datePolls.id}`))
    .where(
      and(
        eq(datePolls.targetSessionId, id),
        inArray(jobs.state, ['pending', 'claimed']),
        // Moved already, and only its notice still to go out: not in the way.
        sql`coalesce(json_extract(${jobs.payload}, '$.wasStartsAt'), ${startsAt}) = ${startsAt}`,
        sql`json_extract(${jobs.payload}, '$.moved') IS NULL`,
        // The date that won can keep its start, and change only when it ends.
        sql`NOT EXISTS (SELECT 1 FROM ${pollDates} WHERE ${pollDates.pollId} = ${datePolls.id}
          AND ${pollDates.outcome} = 'won' AND ${pollDates.startsAt} = ${startsAt} AND ${pollDates.endsAt} = ${endsAt})`
      )
    )
}

/** Decided date polls of it whose follow-up isn't finished: the move itself, or only its notice. */
export function followUps(
  d: ReturnType<typeof db>,
  sessionId: string,
  states: ('pending' | 'claimed')[]
) {
  const { datePolls, jobs } = schema
  return d
    .select({ id: jobs.id })
    .from(datePolls)
    .innerJoin(jobs, eq(jobs.id, sql`${`${APPLY_JOB}:`} || ${datePolls.id}`))
    .where(
      and(
        eq(datePolls.targetSessionId, sessionId),
        inArray(jobs.state, states),
        sql`json_extract(${jobs.payload}, '$.moved') IS NULL`
      )
    )
}

/** The job opening a date poll for it, while it runs. */
export function opening(d: ReturnType<typeof db>, sessionId: string) {
  const { jobs } = schema
  return d
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.id, `${RESCHEDULE_JOB}:${sessionId}`), eq(jobs.state, 'claimed')))
}

/** Whether a date poll is being opened for it right now, or has picked its new date and is about to move it. */
export async function aboutToMove(
  env: Env,
  session: { id: string; startsAt: number; endsAt: number }
): Promise<boolean> {
  const d = db(env)
  if (await applying(d, session).get()) return true
  return (await opening(d, session.id).get()) !== undefined
}
