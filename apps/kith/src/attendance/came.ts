import { sql } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { attendanceRows } from './rows.ts'

/**
 * Whether somebody came to a session that was played, as whoever ran it says on
 * the site. Null takes back what was written about somebody nobody had asked about.
 */
export async function markCame(
  env: Env,
  sessionId: string,
  userId: PersonId,
  came: boolean | null
): Promise<'written' | 'not-played' | 'nobody'> {
  const { attendance, sessions } = schema
  const rows = await attendanceRows(env, sessionId, { ghosts: true })
  if (!rows.some(row => row.userId === userId)) return 'nobody'
  // One statement: said meanwhile to have never happened, its register stays wiped.
  // `gm`, as the buttons on the "Who came?" message write it: a guess never goes back over it.
  const written = await db(env).run(sql`
    INSERT INTO ${attendance} (session_id, user_id, attended, attended_source)
    SELECT ${sessions.id}, ${userId}, ${came === null ? null : Number(came)}, ${came === null ? null : 'gm'}
    FROM ${sessions} WHERE ${sessions.id} = ${sessionId} AND ${sessions.state} = 'PLAYED'
    ON CONFLICT (session_id, user_id) DO UPDATE
    SET attended = excluded.attended, attended_source = excluded.attended_source`)
  if (written.meta.changes === 0) return 'not-played'
  // An empty row would count them in its register: with nothing else in it, it goes.
  if (came === null)
    await db(env).run(sql`DELETE FROM ${attendance}
      WHERE session_id = ${sessionId} AND user_id = ${userId}
        AND coalesce(attended, intent, note, tables_played) IS NULL AND excused = 0`)
  return 'written'
}
