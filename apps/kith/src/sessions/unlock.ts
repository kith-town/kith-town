import { and, desc, eq, sql } from 'drizzle-orm'
import { quorumOf } from '../attendance/quorum.ts'
import { attendanceRows } from '../attendance/rows.ts'
import { SESSION_UNLOCKED } from '../db/audit.ts'
import { db, schema } from '../db/index.ts'
import { refusedOn } from '../db/refused.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { loadProjectionTarget } from '../projection/target.ts'

export type UnlockOutcome = 'unlocked' | 'not-locked' | 'too-late' | 'no-session'

/** Locked, and still to come: under way, it is on whatever anybody answers. */
export const mayUnlock = (session: { state: string; startsAt: number }): boolean =>
  session.state === 'LOCKED' && session.startsAt > Date.now() / 1000

/**
 * Takes answers again on a session its GM locked, until it is due to start.
 *
 * It goes back to how it stood when it was locked, and `SessionLock.unlock`, which runs this, then
 * reads its answers as after any click: somebody out whom the GM isn't playing without puts it on
 * hold. A date poll that locking closed stays closed.
 */
export async function unlockSession(
  env: Env,
  sessionId: string,
  actorId: PersonId
): Promise<UnlockOutcome> {
  const target = await loadProjectionTarget(env, sessionId)
  if (!target) return 'no-session'
  const { state, startsAt } = target.session
  if (state === 'PLAYED' || state === 'CANCELLED') return 'too-late'
  if (state !== 'LOCKED') return 'not-locked'
  if (startsAt <= Date.now() / 1000) return 'too-late'

  const { rule, met, vetoes } = quorumOf(target, await attendanceRows(env, sessionId))
  const before = await lockedFrom(env, sessionId)
  const after =
    before === 'CONFIRMED'
      ? before
      : // Somebody is out, or it is short of its count and its table was told so before it was
        // locked. The GM may have been asked already, so `settle` alone would leave it as on.
        (rule === 'unanimous' && vetoes.length > 0) ||
          (before === 'JEOPARDY' && rule === 'quorum' && !met)
        ? 'JEOPARDY'
        : 'SCHEDULED'
  const d = db(env)
  const { auditLog, sessions } = schema
  try {
    await d.batch([
      d
        .update(sessions)
        .set({
          state: after,
          // Called off or begun since the read: the null takes the whole batch back.
          endsAt: sql`CASE WHEN ${sessions.state} = 'LOCKED' AND ${sessions.startsAt} > unixepoch() THEN ${sessions.endsAt} ELSE NULL END`,
          updatedAt: sql`(unixepoch())`
        })
        .where(eq(sessions.id, sessionId)),
      d.insert(auditLog).values({
        id: crypto.randomUUID(),
        actorUserId: actorId,
        action: SESSION_UNLOCKED,
        targetType: 'session',
        targetId: sessionId,
        detail: { before: 'LOCKED', after }
      })
    ])
  } catch (error) {
    if (refusedOn(error, 'sessions.ends_at')) return 'too-late'
    throw error
  }
  return 'unlocked'
}

/** How it stood when it was last locked. */
async function lockedFrom(env: Env, sessionId: string): Promise<string | undefined> {
  const { auditLog } = schema
  const row = await db(env)
    .select({ detail: auditLog.detail })
    .from(auditLog)
    .where(and(eq(auditLog.targetId, sessionId), eq(auditLog.action, 'session.lock')))
    .orderBy(desc(auditLog.createdAt), desc(sql`rowid`))
    .limit(1)
    .get()
  return (row?.detail as { before?: string } | null)?.before
}
