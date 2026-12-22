// How Kith and its game sites name a person to each other (see ./index.ts).
import type { SignInTables } from '../auth/store'
import { SIGN_IN_TABLES, signInTables } from '../auth/store'
import type { Sql } from '../d1/sql'

/** A Discord id. */
export const DISCORD_ID: RegExp = /^\d{1,20}$/
/**
 * A person as Kith and its sites both name them: their Discord id, or
 * `account:<Kith account id>` for one who signed up by email or Google (the
 * site's account is tied to it, and sign-in names it the same way there).
 */
export const KITH_PERSON: RegExp = /^(?:\d{1,20}|account:[A-Za-z0-9_-]{1,64})$/
/** Whether `id` names a person Kith knows: see {@link KITH_PERSON}. */
export const isKithPerson = (id: unknown): id is string =>
  typeof id === 'string' && KITH_PERSON.test(id)

/** The most older names Kith sends for one person. */
const ALIASES_MAX = 8

const KITH_ACCOUNT = /^[A-Za-z0-9_-]{1,64}$/
export const isDiscord = (id: unknown): id is string =>
  typeof id === 'string' && DISCORD_ID.test(id)

/**
 * The names a call from Kith gives one person, first the one their Sign in
 * with Kith lands under and an account made ahead goes by: the Discord they
 * signed up with (`discordId`), else their Kith account (`account:<accountId>`).
 * Then their other names: that account, a Discord attached to it
 * (`attachedDiscord`), and any `aliases`. A Kith from before `accountId` sends
 * `discordId` (either kind of name) and `aliases` alone. Ill-formed ones are
 * dropped; none when neither `accountId` nor `discordId` names anybody.
 * For `accountIdOfPerson` and `accountForPerson` (`kithtown/worker/auth`).
 */
export function kithNames(raw: unknown): string[] {
  const input = (raw ?? {}) as { [K in keyof KithPersonInput]?: unknown }
  const { accountId, discordId, attachedDiscord } = input
  const account =
    typeof accountId === 'string' && KITH_ACCOUNT.test(accountId) ? `account:${accountId}` : null
  if (account === null && !isKithPerson(discordId)) return []
  const aliases = Array.isArray(input.aliases)
    ? input.aliases.slice(0, ALIASES_MAX).filter(isKithPerson)
    : []
  return [
    ...new Set([
      ...(isDiscord(discordId) ? [discordId] : []),
      ...(account === null ? [] : [account]),
      ...(isKithPerson(discordId) ? [discordId] : []),
      ...(isDiscord(attachedDiscord) ? [attachedDiscord] : []),
      ...aliases
    ])
  ]
}
/** Somebody as Kith sends them on every call; a site reads it with {@link kithNames}. */
export interface KithPersonInput {
  /** Their Kith account's id, which never changes: what the site's own account is tied to. */
  accountId?: string
  /**
   * The Discord they signed up to Kith with. Until every site reads
   * `accountId`, Kith fills it for everybody: `account:<accountId>` for one
   * who signed up by email or Google.
   */
  discordId?: string
  /** A Discord attached to an account that signed up by email or Google, which may come off again. */
  attachedDiscord?: string
  /** Their other names, for a site that does not read `accountId` yet. */
  aliases?: string[]
}

/**
 * Kith's names for somebody, less any `account:<id>` that is this site's own
 * account `<id>` (one with neither Discord nor a tie to Kith): an `account:`
 * name from Kith is Kith's account id, never one of the site's. What a site
 * passes to `accountIdOfPerson` and `accountForPerson` (`kithtown/worker/auth`).
 */
export async function kithNamesHere(
  sql: Sql,
  names: readonly string[],
  tables: SignInTables = SIGN_IN_TABLES
): Promise<string[]> {
  const { accounts } = signInTables(tables)
  const kept: string[] = []
  for (const name of names) {
    if (name.startsWith('account:')) {
      const own = await sql.first<{ own: number }>(
        `select 1 as own from ${accounts} where account_id = ? and discord_id is null and central_id is null`,
        name.slice('account:'.length)
      )
      if (own !== null) continue
    }
    kept.push(name)
  }
  return kept
}
