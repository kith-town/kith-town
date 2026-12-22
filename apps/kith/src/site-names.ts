/**
 * A person's names between Kith and its game sites. A site names somebody
 * without Discord as Kith does, `account:<id>` (their Kith sign-in account's
 * id, `kithtown/worker/auth` `personOfAccount`), and anybody else by their
 * Discord id, and keeps the name it first knew them by. So Kith reads a site's name for somebody as
 * whoever that sign-in account is now (`kithPersonOf`), and names a person to a
 * site as their own hand-off lands there, with their other names (`siteNamesOf`).
 *
 * The sites are moving to one permanent id instead (`accountId`, #360): both
 * are sent until each site reads it (`KithPersonInput`, `@kithtown/worker/kith`).
 */
import type { KithPersonInput } from '@kithtown/worker/kith'
import { asc, eq, or } from 'drizzle-orm'
import { db, schema } from './db/index.ts'
import { discordOf, personOfDiscord } from './db/users.ts'
import type { Env } from './env.ts'
import {
  ACCOUNT_ID,
  accountIdIn,
  type DiscordId,
  isStandIn,
  type PersonId,
  STAND_IN
} from './people.ts'
import { freeAccountId, personOfAccount } from './console/session.ts'

/** The most older names sent for one person (`kithNames` in `kithtown/worker/kith` reads as many). */
const ALIASES_MAX = 8

/**
 * Who a site's name for a person is here now: whoever has that Discord; for
 * `account:<id>`, the person that sign-in account is (its own stand-in, or the
 * Discord it attached since). `null` for a sign-in account Kith has no record of.
 */
export async function kithPersonOf(env: Env, name: string): Promise<PersonId | null> {
  if (!isStandIn(name)) return personOfDiscord(env, name as DiscordId)
  const accountId = name.slice(STAND_IN.length)
  if (accountId === '') return null
  return (await personOfAccount(env, accountId)) ?? null
}

/** One person as Kith names them to a site, the old way (`discordId`, `aliases`) and the new. */
export type SiteNames = KithPersonInput & { discordId: string; aliases: string[] }

/** The permanent id as sent, or nothing for an id that is no account's (a person of before #360's conversion). */
const permanent = (accountId: string): { accountId?: string } =>
  ACCOUNT_ID.test(accountId) ? { accountId } : {}

/**
 * How Kith names a person to a site (`discordId`), and their other names
 * there (`aliases`), for the site to find their account by any of them and to
 * make one ahead under the first: the name their own Sign in with Kith lands
 * as there. That is the stand-in of the account born by email or Google that
 * attached their Discord, where one did (Discord sign-in lands there first,
 * even beside an account born with it), and otherwise their Discord id.
 * `standInFirst` only for a site that names people as Kith does
 * (`TAKES_WITHOUT_DISCORD`); any other gets the Discord id first, as it always
 * has, and refuses a stand-in.
 */
export async function siteNamesOf(
  env: Env,
  person: PersonId,
  standInFirst: boolean
): Promise<SiteNames> {
  const discordId = await discordOf(env, person)
  if (discordId === null) {
    const accountId = accountIdIn(person)
    return { ...permanent(accountId), discordId: `${STAND_IN}${accountId}`, aliases: [] }
  }
  const rows = await db(env)
    .select({
      accountId: schema.signInAccounts.accountId,
      born: schema.signInAccounts.discordId
    })
    .from(schema.signInAccounts)
    .where(
      or(
        eq(schema.signInAccounts.discordId, discordId),
        eq(schema.signInAccounts.linkedDiscordId, discordId)
      )
    )
    .orderBy(asc(schema.signInAccounts.createdAt), asc(schema.signInAccounts.accountId))
    .limit(ALIASES_MAX + 1)
    .all()
  const standIns = rows.filter(row => row.born === null).map(row => `${STAND_IN}${row.accountId}`)
  const first = standIns[0]
  // The account that attached it, else the one born with it, else the one their
  // first sign-in opens, which is their own id unless another account has it (`kithAccount`).
  const attachedTo = rows.find(row => row.born === null)
  const accountId =
    (attachedTo ?? rows[0])?.accountId ?? ((await freeAccountId(env, person)) ? person : undefined)
  const known = {
    ...(accountId === undefined ? {} : permanent(accountId)),
    ...(attachedTo ? { attachedDiscord: discordId } : {})
  }
  if (!standInFirst) return { ...known, discordId, aliases: standIns.slice(0, ALIASES_MAX) }
  if (first === undefined) return { ...known, discordId, aliases: [] }
  return {
    ...known,
    discordId: first,
    aliases: [discordId, ...standIns.slice(1)].slice(0, ALIASES_MAX)
  }
}
