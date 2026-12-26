/**
 * A person's names between Kith and its game sites. Kith names somebody to a
 * site by their permanent id (`siteNamesOf`). A site names them back by their
 * Discord id, or as `account:<id>`, their Kith sign-in account (`kithPersonOf`).
 */
import type { KithPersonInput } from '@kithtown/worker/kith'
import { asc } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import { discordOf, personOfDiscord } from '../db/users.ts'
import type { Env } from '../env.ts'
import { type DiscordId, isStandIn, type PersonId, STAND_IN } from '../people.ts'
import { freeAccountId, personOfAccount, signInAccountOf } from '../console/session.ts'

/**
 * Who a site's name for a person is here now: whoever has that Discord; for
 * `account:<id>`, the person that sign-in account is (itself, or whoever
 * has the Discord it attached since). `null` for a sign-in account Kith has no record of.
 */
export async function kithPersonOf(env: Env, name: string): Promise<PersonId | null> {
  if (!isStandIn(name)) return personOfDiscord(env, name as DiscordId)
  const accountId = name.slice(STAND_IN.length)
  if (accountId === '') return null
  return (await personOfAccount(env, accountId)) ?? null
}

/**
 * How Kith names a person to a site: their sign-in account (`accountId`), and
 * the Discord it was born with (`discordId`) or attached since
 * (`attachedDiscord`). Where one account was born with their Discord and
 * another attached it, the second is them: Discord sign-in lands there. With no
 * account yet, theirs will have their own id, unless some other account has it
 * by now (`kithAccount`), and only the Discord is sent.
 */
export async function siteNamesOf(env: Env, person: PersonId): Promise<KithPersonInput> {
  const discordId = await discordOf(env, person)
  if (discordId === null) return { accountId: person }
  const accounts = await db(env)
    .select({
      id: schema.signInAccounts.accountId,
      born: schema.signInAccounts.discordId
    })
    .from(schema.signInAccounts)
    .where(signInAccountOf(person, discordId))
    .orderBy(asc(schema.signInAccounts.createdAt), asc(schema.signInAccounts.accountId))
    .all()
  const attachedTo = accounts.find(account => account.born === null)
  if (attachedTo) return { accountId: attachedTo.id, attachedDiscord: discordId }
  const accountId = accounts[0]?.id ?? ((await freeAccountId(env, person)) ? person : undefined)
  return { ...(accountId === undefined ? {} : { accountId }), discordId }
}
