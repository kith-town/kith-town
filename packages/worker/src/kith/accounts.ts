// Whose account on a site somebody Kith names is (see ./index.ts).
import type { CampaignCopy, CampaignPerson } from '@kithtown/client'
import { isDiscordId } from '../auth/auth-config'
import type { CentralNaming } from '../auth/store'
import { accountForPerson, accountIdOfPerson, refreshProfile } from '../auth/store'
import type { Sql } from '../d1/sql'
import type { KithPersonInput } from './names'
import { DISCORD_ID, kithNames, kithNamesHere } from './names'
import { ProvisionRefusal } from './refusal'

/**
 * How a site names people (its `HandOffConfig`), and its sign-in's `claimWaiting`: only then is an
 * account made ahead under a Discord username theirs.
 */
export interface SiteNaming extends CentralNaming {
  readonly claimWaiting?: boolean | undefined
}

/** Somebody as Kith names them, with the Discord username a `claimWaiting` site may know them by. */
export type KithNamed = KithPersonInput & { username?: string | undefined }

/** A Discord username (lowercase, 2 to 32 of letters, digits, `_` and `.`). */
const DISCORD_USERNAME: RegExp = /^[a-z0-9_.]{2,32}$/
const usernameOf = ({ username }: KithNamed, { claimWaiting }: SiteNaming): string | undefined =>
  claimWaiting && username !== undefined && DISCORD_USERNAME.test(username) ? username : undefined

/**
 * A Discord avatar, as sign-in keeps one: theirs, under any of their names that
 * is a Discord id (one attached to an account born without it), or Discord's default.
 */
const avatarOf = (names: readonly string[], url: string | null): string | null =>
  url !== null &&
  (names.some(
    name => DISCORD_ID.test(name) && url.startsWith(`https://cdn.discordapp.com/avatars/${name}/`)
  ) ||
    url.startsWith('https://cdn.discordapp.com/embed/avatars/'))
    ? url
    : null

const isNames = (who: KithNamed | readonly string[]): who is readonly string[] => Array.isArray(who)

/**
 * Every account on this site that one of Kith's names for `who` signs in to, first as sign-in
 * would land. One person may hold two: one tied to Kith from before they had Discord, and one
 * Discord signed in to here. `who` may be only their names, as {@link kithNames} gives them.
 *  */
export async function accountsOfKith(
  sql: Sql,
  who: KithNamed | readonly string[],
  naming: SiteNaming
): Promise<string[]> {
  const names = await kithNamesHere(sql, isNames(who) ? who : kithNames(who))
  if (names.length === 0) return []
  const username = isNames(who) ? undefined : usernameOf(who, naming)
  const found = new Set<string>()
  for (const tried of [names, ...names]) {
    const id = await accountIdOfPerson(sql, tried, naming, undefined, undefined, username)
    if (id !== null) found.add(id)
  }
  return [...found]
}

/**
 * The account of `who`, made now as their first sign-in would make it if they have none: its id,
 * and what the site's rooms call them. One made ahead that has no name yet takes Kith's. Throws a
 * {@link ProvisionRefusal} for somebody Kith has no name for.
 */
export async function accountForKith(
  sql: Sql,
  who: CampaignPerson,
  naming: SiteNaming,
  now: number = Date.now()
): Promise<{ accountId: string; person: string }> {
  const all = kithNames(who)
  const names = await kithNamesHere(sql, all)
  if (names.length === 0) throw new ProvisionRefusal('Not a Kith.town account')
  const profile = { name: who.name.trim() || null, avatarUrl: avatarOf(all, who.avatarUrl) }
  const username = usernameOf(who, naming)
  const made = await accountForPerson(
    sql,
    names,
    { ...profile, ...(username === undefined ? {} : { username }) },
    now,
    naming
  )
  const saved = await sql.first<{ name: string | null }>(
    'select name from accounts where account_id = ?',
    made.accountId
  )
  if (saved?.name === null) await refreshProfile(sql, made.accountId, profile, now)
  return made
}

/**
 * Kith's `person` for account `accountId` here, as a change names them; or for a player with no
 * account here yet, whom the site lists by that `person`. Null for nobody on the copy.
 */
export async function personOnCopy(
  sql: Sql,
  copy: CampaignCopy,
  accountId: string,
  naming: SiteNaming
): Promise<string | null> {
  for (const player of copy.players)
    if (
      player.person === accountId ||
      (await accountsOfKith(sql, player, naming)).includes(accountId)
    )
      return player.person
  return null
}

/**
 * Whether Kith names somebody so: a Discord id, or `account:<id>` of an account here tied to
 * Kith's account `<id>`. Never this site's own account ids, nor a test account.
 */
export async function kithKnows(sql: Sql, person: string): Promise<boolean> {
  if (isDiscordId(person)) return true
  if (!person.startsWith('account:')) return false
  const tied = await sql.first(
    'select 1 as tied from accounts where central_id = ?',
    `kith:${person.slice('account:'.length)}`
  )
  return tied !== null
}
