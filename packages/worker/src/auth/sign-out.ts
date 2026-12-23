// Signing somebody out of a site that takes hand-offs, for the central site.
import type { Sql } from '../d1'
import { RENEWED_LESS_MS } from './session-times'
import type { CentralNaming, SignInTables } from './store'
import { accountIdOfPerson, SESSION_MS, SIGN_IN_TABLES, signInTables } from './store'

/**
 * Somebody whose way in changed on the central site at `at` (epoch ms), signed
 * out here: every session of the accounts any of `names` signs in to, but one
 * opened since. Told more than an hour late, those opened since go too, as a
 * renewed one looks the same by then. Safe to repeat.
 */
export async function signOutPerson(
  sql: Sql,
  names: readonly string[],
  at: number,
  handOff: CentralNaming,
  tables: SignInTables = SIGN_IN_TABLES,
  now: number = Date.now()
): Promise<void> {
  const { sessions } = signInTables(tables)
  const ids = await Promise.all(names.map(name => accountIdOfPerson(sql, name, handOff, tables)))
  for (const id of new Set(ids)) {
    if (id === null) continue
    if (now - at >= RENEWED_LESS_MS)
      await sql.run(`delete from ${sessions} where account_id = ?`, id)
    // One opened lasts `SESSION_MS`; one renewed, too little less to pass for it yet.
    else
      await sql.run(
        `delete from ${sessions} where account_id = ? and expires_at < ?`,
        id,
        at + SESSION_MS
      )
  }
}
