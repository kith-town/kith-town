// Whose account on a site somebody Kith names is (see ./index.ts).
import type { CampaignCopy, CampaignPerson } from '@kithtown/client'
import { isDiscordId } from '../auth/auth-config'
import type { CentralNaming } from '../auth/store'
import {
  ACCOUNT_SUBJECT,
  accountForPerson,
  centralOf,
  refreshProfile,
  TEST_SUBJECT,
  waitingFor
} from '../auth/store'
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
 */
export async function accountsOfKith(
  sql: Sql,
  who: KithNamed | readonly string[],
  naming: SiteNaming
): Promise<string[]> {
  const [found] = await accountsOfEach(sql, [who], naming)
  return found ?? []
}

/** An account as {@link accountsOfEach} looks for one. */
interface Found {
  readonly account_id: string
  readonly discord_id: string | null
  readonly central_id: string | null
  readonly linked_discord_id?: string | null
}

/**
 * {@link accountsOfKith} for several people, in the order given and in one read however many they
 * are: a database far from its Worker answers each read only after the trip there and back.
 * It picks as `accountIdOfPerson` does (`kithtown/worker/auth`).
 */
export async function accountsOfEach(
  sql: Sql,
  people: readonly (KithNamed | readonly string[])[],
  naming: SiteNaming
): Promise<string[][]> {
  const asked = people.map(who => ({
    names: isNames(who) ? who : kithNames(who),
    username: isNames(who) ? undefined : usernameOf(who, naming)
  }))
  const named = new Set(asked.flatMap(({ names }) => names))
  if (named.size === 0) return people.map(() => [])
  const central = centralOf(naming)
  const discords: string[] = []
  const ids: string[] = []
  for (const name of named)
    if (name.startsWith(ACCOUNT_SUBJECT)) ids.push(name.slice(ACCOUNT_SUBJECT.length))
    else if (name !== '' && !name.startsWith(TEST_SUBJECT)) discords.push(name)
  const ahead = asked.flatMap(({ username }) =>
    username === undefined ? [] : waitingFor(username)
  )

  const rows = (attached: boolean): Promise<Found[]> =>
    sql.all<Found>(
      `select account_id, discord_id, central_id${attached ? ', linked_discord_id' : ''} from accounts
       where discord_id in (select value from json_each(?1))
         or account_id in (select value from json_each(?2))
         or central_id in (select value from json_each(?3))
         ${attached ? 'or linked_discord_id in (select value from json_each(?4))' : ''}`,
      JSON.stringify([...discords, ...ahead]),
      JSON.stringify(ids),
      JSON.stringify(ids.map(id => `${central}:${id}`)),
      ...(attached ? [JSON.stringify(discords)] : [])
    )
  const found = await rows(true).catch((error: unknown) => {
    // A site without the column has nobody's Discord attached.
    if (/no such column/i.test(String(error))) return rows(false)
    throw error
  })

  const by = (of: (row: Found) => string | null | undefined) =>
    new Map(found.flatMap(row => (of(row) ? [[of(row), row.account_id] as const] : [])))
  const byDiscord = by(row => row.discord_id)
  const byAttached = by(row => row.linked_discord_id)
  const byTie = by(row => row.central_id)
  // This site's own account under an id Kith gave another: never whom Kith means (`kithNamesHere`).
  const own = new Set(
    found
      .filter(row => row.discord_id === null && row.central_id === null)
      .map(row => row.account_id)
  )
  return asked.map(({ names, username }) => {
    const signsIn = (name: string): string | undefined => {
      if (!name.startsWith(ACCOUNT_SUBJECT))
        return (
          byAttached.get(name) ??
          byDiscord.get(name) ??
          (username === undefined ? undefined : byDiscord.get(waitingFor(username)))
        )
      const id = name.slice(ACCOUNT_SUBJECT.length)
      return own.has(id) ? undefined : byTie.get(`${central}:${id}`)
    }
    const ties = names.filter(name => name.startsWith(ACCOUNT_SUBJECT))
    const others = names.filter(name => !name.startsWith(ACCOUNT_SUBJECT))
    // Where their sign-in lands is by a tie first, then whatever else they have, as named.
    const first = [...ties, ...others].map(signsIn).find(id => id !== undefined)
    const all = [first, ...names.map(signsIn)].filter(id => id !== undefined)
    return [...new Set(all)]
  })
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
  const accounts = await accountsOfEach(sql, copy.players, naming)
  const theirs = copy.players.find(
    (player, n) => player.person === accountId || accounts[n]?.includes(accountId)
  )
  return theirs?.person ?? null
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
