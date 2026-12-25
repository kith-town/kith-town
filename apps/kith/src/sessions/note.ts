import { and, eq, notInArray, sql } from 'drizzle-orm'
import { SESSION_NOTED } from '../db/audit.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'

/** Short enough to go whole into every reminder, whatever else a post has to leave out. */
export const SESSION_NOTE_MAX = 300

/**
 * The one note a session carries: its GM's word to the party ("Level up before Saturday"), on one
 * line. Empty takes it off. Nobody is told as it is written: it is shown with the session, and goes
 * out with its reminder.
 */
export async function noteSession(
  env: Env,
  sessionId: string,
  text: string,
  actor: PersonId
): Promise<{ note: string | null } | 'over' | 'no-session'> {
  const d = db(env)
  const { sessions, auditLog } = schema
  const note = text.replace(/\s+/g, ' ').trim() || null
  const session = await d
    .select({ note: sessions.note, state: sessions.state })
    .from(sessions)
    .where(eq(sessions.id, sessionId))
    .get()
  if (!session) return 'no-session'
  if (session.state === 'PLAYED' || session.state === 'CANCELLED') return 'over'
  if (session.note === note) return { note }
  await d.batch([
    d
      .update(sessions)
      .set({ note, updatedAt: sql`(unixepoch())` })
      .where(and(eq(sessions.id, sessionId), notInArray(sessions.state, ['PLAYED', 'CANCELLED']))),
    d.insert(auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action: SESSION_NOTED,
      targetType: 'session',
      targetId: sessionId,
      detail: { before: session.note, after: note }
    })
  ])
  return { note }
}
