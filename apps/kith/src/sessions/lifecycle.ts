import type { PersonId } from '../people.ts'
import { and, eq, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { SESSION_CANCELLED, SESSION_RESTORED } from '../db/audit.ts'
import { db, schema } from '../db/index.ts'
import { enqueueUnprojection } from '../projection/outbox.ts'
import { loadProjectionTarget } from '../projection/target.ts'
import { closePollsFor } from '../polls/close-for.ts'
import { postNoticeOnce } from '../attendance/notice.ts'
import { cancelledSessionNotice } from '../attendance/standing-notices.ts'
import { owedSince, regularMoveOwed } from './changed-news.ts'
import { rearmStatement } from '../jobs/arm.ts'
import { armNews, newDayUnsent } from '../notify/news-job.ts'
import { unreadStatements } from './unread-news.ts'

/**
 * Locking a session, and calling one off.
 *
 * Domain functions, not console handlers. The console is a caller — that is what
 * keeps "every write lands in `audit_log`" true rather than hopeful, and it is
 * why the cancel that the bot would do and the cancel a button does are the same
 * cancel rather than two that drift.
 *
 * The third action #43 asks for, opening a targeted poll, is already a domain
 * function: `openPoll`. There is deliberately nothing here for it.
 */
export type SessionAction = 'locked' | 'cancelled' | 'already' | 'no-session' | 'too-late'

/**
 * The table has stopped moving.
 *
 * Intent changes are refused from here on, the jeopardy check stops treating it
 * as waiting, and a click cannot confirm it. **Nothing unlocks**, for the reason
 * a locked game day does not: a table that can be un-stopped by a click never
 * really stopped, and re-opening one is a decision about a different evening.
 *
 * A session that is already over, or already off, is too late to lock — and
 * saying so is better than a no-op that reads as success.
 */
export async function lockSession(
  env: Env,
  sessionId: string,
  actor: PersonId | null = null
): Promise<SessionAction> {
  const d = db(env)
  const session = await d
    .select({ state: schema.sessions.state })
    .from(schema.sessions)
    .where(eq(schema.sessions.id, sessionId))
    .get()

  if (!session) return 'no-session'
  if (session.state === 'LOCKED') return 'already'
  if (session.state === 'PLAYED' || session.state === 'CANCELLED') return 'too-late'

  await d.batch([
    d
      .update(schema.sessions)
      .set({ state: 'LOCKED', updatedAt: sql`(unixepoch())` })
      .where(eq(schema.sessions.id, sessionId)),
    audit(d, actor, 'session.lock', sessionId, { before: session.state, after: 'LOCKED' }),
    // A poll left open could still move it.
    ...closePollsFor(d, sessionId)
  ])

  return 'locked'
}

/**
 * It is off.
 *
 * Three things, and the order is the usual one: D1 first because it is the
 * source of truth, and with it any date poll still open to move it is closed;
 * then the deletes, which are queue messages rather than calls;
 * then the notice, as a **new message** (`postCancelledNotice` says where).
 *
 * The deletes are not gated on the session still being projectable. `project`'s
 * retract branch is deliberately ungated for exactly this, and gating them would
 * strand a cancelled session's event on everybody's calendar for good.
 *
 * No `ics_sequence` here. That column arrives on the other root of this phase,
 * and the bump belongs inside this function rather than in a console handler —
 * which is what lets this slice be green on its own and means the console gets
 * the bump for free the moment both roots are in `main`. A handler that
 * incremented a sequence itself would be the second place that does.
 */
export const CANCELLED_NOTICE_JOB = 'session.cancelled-notice'

export async function cancelSession(
  env: Env,
  sessionId: string,
  actor: PersonId | null = null,
  /** Post the notice from the next drain, which tries again when Discord won't take it. */
  { noticeLater = false }: { noticeLater?: boolean } = {}
): Promise<SessionAction> {
  const target = await loadProjectionTarget(env, sessionId)
  if (!target) return 'no-session'
  if (target.session.state === 'CANCELLED') return 'already'
  if (target.session.state === 'PLAYED') return 'too-late'

  const before = target.session.state
  const d = db(env)
  const unread = await unreadStatements(env, target, { actor })
  // Read now: that news leaves out a session that is off, and is gone by the time ours is said.
  const regular = await regularMoveOwed(d, target.campaign?.id, target.session)
  const told = regular?.was
  const unsent = await newDayUnsent(d, target.campaign?.id, target.session)
  const mailed = unsent?.mailWas ?? unsent?.was
  const move = regular ?? unsent
  const noticeId = `${CANCELLED_NOTICE_JOB}:${sessionId}`

  await d.batch([
    d
      .update(schema.sessions)
      .set({ state: 'CANCELLED', updatedAt: sql`(unixepoch())` })
      .where(eq(schema.sessions.id, sessionId)),
    audit(d, actor, SESSION_CANCELLED, sessionId, {
      before,
      after: 'CANCELLED',
      // Put back on, it still has this to say: to all, or to those on email.
      ...(move
        ? { move: { ...move, mailed: unsent === undefined }, posted: regular === undefined }
        : {})
    }),
    ...unread,
    ...closePollsFor(d, sessionId),
    // With the state, so a session can't be off with nobody owed the news.
    ...(noticeLater
      ? [
          rearmStatement(d, [
            {
              id: noticeId,
              kind: CANCELLED_NOTICE_JOB,
              payload: { sessionId },
              runAt: Math.floor(Date.now() / 1000)
            }
          ]),
          // Arming it again keeps what an earlier call-off's said.
          d
            .update(schema.jobs)
            .set({
              payload: {
                sessionId,
                ...(told === undefined ? {} : { told }),
                ...(mailed === undefined ? {} : { mailed })
              }
            })
            .where(eq(schema.jobs.id, noticeId))
        ]
      : [])
  ])

  await enqueueUnprojection(env, sessionId)

  if (!noticeLater) await postCancelledNotice(env, sessionId, told)
  return 'cancelled'
}

/**
 * The "It's off" note, as the ledger knows it: its own for each time it is
 * called off, as Discord takes a second one under the first one's name for a retry.
 */
export async function cancelledNoticeRef(env: Env, sessionId: string) {
  const { auditLog } = schema
  const back = await db(env).$count(
    auditLog,
    and(
      eq(auditLog.targetType, 'session'),
      eq(auditLog.targetId, sessionId),
      eq(auditLog.action, SESSION_RESTORED)
    )
  )
  const label = back === 0 ? 'cancelled' : `cancelled:${back}`
  return { surface: 'discord', kind: 'message', targetId: sessionId, label } as const
}

/**
 * The "It's off" note. A running campaign's evening is news for the whole
 * table, so it goes in the campaign's own scheduling channel rather than down
 * in the thread (never the server-wide one). A game day's lives in the day's
 * thread, where its signups are.
 */
async function postCancelledNotice(
  env: Env,
  sessionId: string,
  /** The start the table knew, where its regular day had just moved and nobody was told. */
  told: number | undefined
): Promise<void> {
  // Its label first: put back on in between, the next time it is off needs the next one.
  const { label } = await cancelledNoticeRef(env, sessionId)
  // Re-read: the notice says the session is off, and it should be rendering the
  // row that says so rather than the one from before the write.
  // Said even of a campaign hidden since: the table was told it was on.
  const off = await loadProjectionTarget(env, sessionId, { evenOff: true })
  if (!off || off.session.state !== 'CANCELLED') return
  // A new message, claimed under its own label so a retry posts nothing.
  // Nothing in this path edits the attendance post — it renders from D1, so the
  // next click on it shows the new state on its own.
  const heard = told ?? (await owedSince(db(env), sessionId))?.was.startsAt
  await postNoticeOnce(env, off, label, cancelledSessionNotice(off, heard), {
    inChannel: off.campaign !== null
  })
}

/**
 * It never happened, said after the fact: a session Kith marked PLAYED from
 * what people said, which in fact was called off. The register Kith assumed
 * is wiped (nobody attended an evening that didn't run), the calendar entries
 * come down, and nothing is posted: the table already knows, and an "It's
 * off" for last night would only confuse them.
 */
export async function cancelPlayed(
  env: Env,
  sessionId: string,
  actor: PersonId | null = null
): Promise<'cancelled' | 'already' | 'not-played' | 'no-session'> {
  const d = db(env)
  const session = await d
    .select({ state: schema.sessions.state })
    .from(schema.sessions)
    .where(eq(schema.sessions.id, sessionId))
    .get()
  if (!session) return 'no-session'
  if (session.state === 'CANCELLED') return 'already'
  if (session.state !== 'PLAYED') return 'not-played'

  await d.batch([
    d
      .update(schema.sessions)
      .set({ state: 'CANCELLED', updatedAt: sql`(unixepoch())` })
      .where(and(eq(schema.sessions.id, sessionId), eq(schema.sessions.state, 'PLAYED'))),
    d
      .update(schema.attendance)
      .set({ attended: null, attendedSource: null })
      .where(eq(schema.attendance.sessionId, sessionId)),
    audit(d, actor, 'session.cancel-after', sessionId, { before: 'PLAYED', after: 'CANCELLED' })
  ])
  await enqueueUnprojection(env, sessionId)
  return 'cancelled'
}

function audit(
  d: ReturnType<typeof db>,
  actorUserId: PersonId | null,
  action: string,
  targetId: string,
  detail: Record<string, unknown>
) {
  return d.insert(schema.auditLog).values({
    id: crypto.randomUUID(),
    actorUserId,
    action,
    targetType: 'session',
    targetId,
    detail
  })
}

/** The drain's half of a call-off that left its note for later. */
export async function postCancelledLater(
  env: Env,
  {
    sessionId,
    told: known,
    mailed
  }: {
    sessionId?: string
    /** The start the table knew, and the one those on email did. */
    told?: number
    mailed?: number
  },
  /** Its post is being tried again (`armNews`). */
  retried: boolean
): Promise<void> {
  if (!sessionId) throw new Error(`${CANCELLED_NOTICE_JOB} has no sessionId`)
  const target = await loadProjectionTarget(env, sessionId, { evenOff: true })
  // Refused until the evening was over: "It's off" for last night only confuses.
  if (!target || target.session.endsAt <= Math.floor(Date.now() / 1000)) return
  const { label } = await cancelledNoticeRef(env, sessionId)
  const told = mailed ?? (await owedSince(db(env), sessionId))?.was.startsAt
  await armNews(
    env,
    { what: 'called-off', sessionId, label, ...(told === undefined ? {} : { told }) },
    retried
  )
  await postCancelledNotice(env, sessionId, known)
}
