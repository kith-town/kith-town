import type { Sql } from '../d1/sql'
import type { HandOffConfig } from './auth-config'
import {
  ACCOUNT,
  ATTACHED_PATH,
  type DiscordUser,
  SIBLING_TIMEOUT_MS,
  discordAvatar,
  inTime
} from './auth-shared'
import type { AuthCtx } from './context'
import {
  SIGN_IN_TABLES,
  type SignInTables,
  accountIdOfCentral,
  saveTiedAccount,
  signInTables
} from './store'

/**
 * The central site's account a Discord is attached to there, as this site ties
 * to it (`<site>:<account>`), asked of its Worker over `HandOffConfig.relay`.
 * `null` where it is attached to none, or this site asks nobody. Throws when
 * the central site did not say.
 */
export async function centralOfAttached(
  handOff: Pick<HandOffConfig, 'relay' | 'trusts'> | undefined,
  discordId: string
): Promise<string | null> {
  const { relay, trusts } = handOff ?? {}
  if (relay === undefined || trusts === undefined) return null
  const asked = new Request(`https://${trusts}.relay${ATTACHED_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ discordId })
  })
  // The whole answer in time, not only its headers.
  const { status, body } = await inTime(
    Promise.resolve(relay.fetch(asked)).then(async res => ({
      status: res.status,
      body: res.ok ? ((await res.json()) as { account?: unknown }) : null
    })),
    trusts,
    SIBLING_TIMEOUT_MS
  )
  // A central site from before it could be asked.
  if (status === 404) return null
  if (body === null) throw new Error(`${trusts} answered ${status} for an attached Discord`)
  const { account } = body
  if (account === null) return null
  if (typeof account !== 'string' || !ACCOUNT.test(account))
    throw new Error(`${trusts} named no account for an attached Discord`)
  return `${trusts}:${account}`
}

/**
 * The account here of somebody whose Discord is attached to their account at
 * the central site, for a caller that knows them by Discord alone (the site's
 * bot) and found no account of that Discord's own. `null` for nobody here.
 * Throws when the central site did not say.
 */
export async function accountIdOfAttached(
  sql: Sql,
  handOff: Pick<HandOffConfig, 'relay' | 'trusts'> | undefined,
  discordId: string,
  tables?: SignInTables
): Promise<string | null> {
  const central = await centralOfAttached(handOff, discordId)
  return central === null ? null : accountIdOfCentral(sql, central, tables)
}

/**
 * The account here tied to the central site's account `centralId`, made now if
 * need be: tied to that account and never to the Discord, which may come off.
 * So, as through Sign in with the central site, the account has no Discord of
 * its own: it is no admin by one (`AuthConfig.adminIds`).
 */
export async function tiedToCentral(
  c: AuthCtx,
  centralId: string,
  user: DiscordUser,
  at: number
): Promise<string> {
  const tied = await accountIdOfCentral(c.config.sql, centralId, c.tables)
  if (tied !== null) return tied
  const accountId = crypto.randomUUID()
  try {
    await saveTiedAccount(
      c.config.sql,
      {
        accountId,
        centralId,
        discordId: null,
        name: user.global_name || user.username,
        avatarUrl: discordAvatar(user)
      },
      at,
      c.tables
    )
    return accountId
  } catch (error) {
    // Made by a hand-off in another tab meanwhile.
    const made = await accountIdOfCentral(c.config.sql, centralId, c.tables)
    if (made === null) throw error
    return made
  }
}

/** An account just made and signed in to by nobody yet, gone; one somebody has a session on stays. */
export async function forgetUnused(
  sql: Sql,
  accountId: string,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<void> {
  const { accounts, sessions } = signInTables(tables)
  await sql.run(
    `delete from ${accounts} where account_id = ?
       and not exists (select 1 from ${sessions} where account_id = ?)`,
    accountId,
    accountId
  )
}
