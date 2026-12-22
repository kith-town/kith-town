import type { Sql } from '../d1/sql'
import { reportError } from '../errors/server'

/**
 * A session kept until `until`: whether it was. A failure is reported, never
 * thrown: the session still stands, and the next read tries again.
 */
export async function renewSession(
  sql: Sql,
  sessions: string,
  id: string,
  until: number
): Promise<boolean> {
  try {
    await sql.run(`update ${sessions} set expires_at = ? where id = ?`, until, id)
    return true
  } catch (err) {
    reportError(err, { step: 'renew-session' })
    return false
  }
}
