import type { Sql } from '../d1/sql'
import { reportError } from '../errors/server'
import { accountById, SIGN_IN_TABLES, type SignInTables, signInTables } from './store'

/**
 * {@link forgetAccount} for one whose address nobody confirmed, tried once more should it
 * fail: `gone`, `confirmed` meanwhile and kept, or `stays` where it could not be taken away.
 */
export async function forgetUnconfirmed(
  sql: Sql,
  accountId: string,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<'gone' | 'confirmed' | 'stays'> {
  const { accounts, sessions } = signInTables(tables)
  const forget = async (): Promise<'gone' | 'confirmed'> => {
    // Each checks for itself, so a link opened in between keeps the account.
    await sql.run(
      `delete from ${sessions} where account_id =
         (select account_id from ${accounts} where account_id = ? and email_verified_at is null)`,
      accountId
    )
    await sql.run(
      `delete from ${accounts} where account_id = ? and email_verified_at is null`,
      accountId
    )
    return (await accountById(sql, accountId, tables)) === null ? 'gone' : 'confirmed'
  }
  return forget()
    .catch(forget)
    .catch(err => {
      reportError(err, { step: 'sign-up-unmailed' })
      return 'stays'
    })
}
