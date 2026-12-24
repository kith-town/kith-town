import { and, eq } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { inviteEverywhere } from '../hub/server-invite.ts'
import { failUnlessChanged, mergePeople, renamePerson } from '../people-move.ts'
import { type DiscordId, type PersonId, personIdFor, STAND_IN } from '../people.ts'
import { ensureUser, mintFeedToken, personOfDiscord } from '../db/users.ts'
import { mintState, readCookie, SESSION_COOKIE, sign, verify } from './cookies.ts'
import { personOfAccount, SIGN_IN_TABLES } from './session.ts'
import { sha256Hex } from '@kithtown/worker/auth'

/**
 * Attaching Discord to an account born by email or Google (Account, "Link
 * Discord"), through Kith's own Discord sign-in. Either then signs in as the
 * same person, who stays who they were. When Kith already knows that Discord as
 * somebody (they signed in with it before), the two are merged only once they say so
 * (Jrvs, 16 Dec: "Offer to merge").
 */
export const ATTACH_COOKIE = 'kith_attach'
export const MERGE_COOKIE = 'kith_merge'
const SECONDS = 10 * 60

const cookie = (pair: string, maxAge: number) =>
  `${pair}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`

/** Set by `/console/login?attach=1`: the Discord sign-in that follows attaches. */
export const attachCookie = (): string => cookie(`${ATTACH_COOKIE}=1`, SECONDS)

/**
 * The account of the cookie's live session, when it is somebody on Kith (its
 * address confirmed) with no Discord of its own or attached.
 */
export async function standInAccountOf(
  env: Env,
  cookieHeader: string | undefined,
  now: Date
): Promise<string | undefined> {
  const raw = readCookie(cookieHeader, SESSION_COOKIE)
  if (!raw) return undefined
  const { accounts, sessions } = SIGN_IN_TABLES
  const row = await env.DB.prepare(
    `select ${accounts}.account_id as id from ${sessions}
     join ${accounts} on ${accounts}.account_id = ${sessions}.account_id
     where ${sessions}.id = ? and ${sessions}.expires_at > ?
       and ${accounts}.discord_id is null and ${accounts}.linked_discord_id is null
       and (${accounts}.password_email is null or ${accounts}.email_verified_at is not null)`
  )
    .bind(await sha256Hex(raw), now.getTime())
    .first<{ id: string }>()
  return row?.id
}

/** The kit's proof that this browser signed in within ten minutes (`freshSet`, cookie prefix `kith`). */
const FRESH_COOKIE = 'kith_fresh'

/**
 * Whether this browser signed in to the account within the last ten minutes:
 * attaching asks for it, as the kit's own attach does, so a copied session
 * cookie alone cannot hand an account's things to somebody else's Discord.
 */
export async function signedInJustNow(
  env: Env,
  cookieHeader: string | undefined,
  accountId: string,
  now: Date
): Promise<boolean> {
  const fresh = readCookie(cookieHeader, FRESH_COOKIE)
  if (!fresh || !/^[0-9a-f]{64}$/.test(fresh)) return false
  const row = await env.DB.prepare(
    "select 1 as n from sign_in_tokens where id = ? and kind = 'fresh' and account_id = ? and expires_at > ?"
  )
    .bind(await sha256Hex(fresh), accountId, now.getTime())
    .first()
  return row !== null
}

/**
 * The cookie that says so after a sign-in with Discord, which Kith answers
 * itself, or undefined: only for the account's own Discord. One attached to an
 * account born another way changes nothing of how it signs in (as `signInsOf`).
 */
export async function freshCookie(
  env: Env,
  session: string,
  now: Date
): Promise<string | undefined> {
  const { accounts, sessions } = SIGN_IN_TABLES
  // 32 bytes, as the kit's own.
  const token = mintState() + mintState()
  try {
    // The account's spent ones go, so signing in again and again piles none up.
    await env.DB.prepare(
      `delete from sign_in_tokens where kind = 'fresh' and expires_at <= ?
         and account_id = (select account_id from ${sessions} where id = ?)`
    )
      .bind(now.getTime(), await sha256Hex(session))
      .run()
    const made = await env.DB.prepare(
      `insert into sign_in_tokens (id, account_id, kind, expires_at)
       select ?, a.account_id, 'fresh', ? from ${sessions} s
       join ${accounts} a on a.account_id = s.account_id
       where s.id = ? and a.discord_id is not null returning id`
    )
      .bind(await sha256Hex(token), now.getTime() + SECONDS * 1000, await sha256Hex(session))
      .first()
    return made ? cookie(`${FRESH_COOKIE}=${token}`, SECONDS) : undefined
  } catch (error) {
    // The sign-in stands; only linking waits for the next one.
    console.warn('sign-in: could not note it as just now', error)
    return undefined
  }
}

export type Attached = 'attached' | 'merge' | 'taken'

/**
 * Attaches `discordId` to the account, or says why not yet: Kith knows that
 * Discord as somebody already (`merge`, offered on Account), or another
 * account has it attached (`taken`).
 */
export async function attachDiscord(
  env: Env,
  accountId: string,
  discordId: DiscordId
): Promise<Attached> {
  if (await takenElsewhere(env, accountId, discordId)) return 'taken'
  const who = await known(env, discordId)
  if (who === 'met') return 'merge'
  // Only named there (by a game site, as a table's GM): theirs, with nobody to ask about.
  return join(env, accountId, discordId, who === 'named')
}

const takenElsewhere = async (env: Env, accountId: string, discordId: DiscordId) =>
  (await env.DB.prepare(
    `select 1 as n from ${SIGN_IN_TABLES.accounts} where linked_discord_id = ? and account_id <> ?`
  )
    .bind(discordId, accountId)
    .first()) !== null

/**
 * Whom Kith keeps under that Discord: somebody it has met (they signed in with
 * it, used the bot, so it knows their name, or have a place at a table),
 * somebody only named to it (`ensureUser`), or nobody.
 */
const known = async (env: Env, discordId: DiscordId): Promise<'met' | 'named' | undefined> => {
  const row = await env.DB.prepare(
    `select username is not null or exists (select 1 from ${SIGN_IN_TABLES.accounts} a
       where a.discord_id = users.discord_user_id)
       or exists (select 1 from campaign_members m where m.user_id = users.discord_id)
       or exists (select 1 from signups s where s.user_id = users.discord_id)
       or exists (select 1 from server_requests r where r.user_id = users.discord_id) as met
     from users where discord_user_id = ?`
  )
    .bind(discordId)
    .first<{ met: number }>()
  return row ? (row.met ? 'met' : 'named') : undefined
}

/**
 * Attaches, in one batch: the person the account is now has that Discord too.
 * With `merge` (they said yes, or were only named here) whoever Kith knew that Discord as becomes them.
 * Nothing changes when the account got a Discord meanwhile (another tab), when
 * another account attached that Discord first (`taken`), or when Kith came to
 * know that Discord as somebody on the way (`merge`: offered, never done
 * unasked).
 */
export async function join(
  env: Env,
  accountId: string,
  discordId: DiscordId,
  merge: boolean
): Promise<Attached> {
  const person = await personOfAccount(env, accountId)
  if (person === undefined) throw new Error('no such account')
  const attach = [
    env.DB.prepare(
      `update ${SIGN_IN_TABLES.accounts} set linked_discord_id = ?
       where account_id = ? and discord_id is null and linked_discord_id is null`
    ).bind(discordId, accountId),
    failUnlessChanged(env)
  ]
  try {
    // Their row may wait on a first visit, and a merge needs somebody to merge into.
    if (merge) {
      await mergePeople(
        env,
        await personOfDiscord(env, discordId),
        await ensureUser(env, person),
        discordId,
        attach
      )
    }
    // Somebody to DM now: their row said nobody (`welcomeStandIn`).
    else
      await env.DB.batch([
        ...attach,
        env.DB.prepare(
          `INSERT INTO users (discord_id, discord_user_id, feed_token) VALUES (?, ?, ?)
           ON CONFLICT (discord_id) DO UPDATE
             SET discord_user_id = excluded.discord_user_id, dm_state = 'unknown', bot = NULL`
        ).bind(person, discordId, mintFeedToken()),
        // What is kept under the Discord id alone is theirs too (`newPerson`).
        ...renamePerson(env, personIdFor(discordId), person)
      ])
    // The Discord is theirs whatever happens here.
    await inviteEverywhere(env, person).catch((error: unknown) =>
      console.error('inviting them to their campaigns’ servers', person, error)
    )
    return 'attached'
  } catch (error) {
    if (await takenElsewhere(env, accountId, discordId)) return 'taken'
    if (!merge && (await known(env, discordId))) return 'merge'
    throw error
  }
}

export type Method = 'discord' | 'google'

interface SignIns {
  account: string
  person: PersonId
  /**
   * What can come off it. Discord while the person is this account's own, not
   * the Discord's (as an attach before 22 Dec left them); Google beside a
   * password, since signed in with Discord alone the account is out of reach.
   */
  attached: Method[]
  /** Signed in with a Discord attached to another account of theirs, where the others are managed. */
  elsewhere: boolean
  /** Every way in it has: whether Discord and Google do, and the address its password goes with. */
  has: { discord: boolean; google: boolean; email: string | null }
  /** The ways in that may change the others (`freshCookie`), as the sign-in page's `methods`. */
  own: string
}

/** How the account the cookie's session is of signs in, or undefined with nobody signed in. */
export async function signInsOf(
  env: Env,
  cookieHeader: string | undefined,
  now: Date
): Promise<SignIns | undefined> {
  const raw = readCookie(cookieHeader, SESSION_COOKIE)
  if (!raw) return undefined
  const { accounts, sessions } = SIGN_IN_TABLES
  const row = await env.DB.prepare(
    `select a.account_id as account, a.discord_id is not null as born,
       exists (select 1 from users u where u.discord_user_id = a.linked_discord_id
         and u.discord_id = a.account_id) as linked,
       a.linked_discord_id is not null as attached,
       a.google_id is not null as google, a.password_hash is not null as password,
       a.password_email as email,
       exists (select 1 from ${accounts} b where b.linked_discord_id = a.discord_id) as elsewhere
     from ${sessions} s join ${accounts} a on a.account_id = s.account_id
     where s.id = ? and s.expires_at > ?`
  )
    .bind(await sha256Hex(raw), now.getTime())
    .first<{
      account: string
      born: number
      linked: number
      attached: number
      google: number
      password: number
      email: string | null
      elsewhere: number
    }>()
  const person = row && (await personOfAccount(env, row.account))
  if (!row || person === undefined || person === null) return undefined
  return {
    account: row.account,
    person,
    attached: [
      ...(row.linked && (row.google || row.password) ? ['discord' as const] : []),
      ...(row.google && (row.born || row.password) ? ['google' as const] : [])
    ],
    elsewhere: row.elsewhere === 1,
    has: {
      discord: row.born === 1 || row.attached === 1,
      google: row.google === 1,
      email: row.password ? row.email : null
    },
    own: [
      ...(row.password ? ['email'] : []),
      ...(row.google ? ['google'] : []),
      ...(row.born ? ['discord'] : [])
    ].join(' ')
  }
}

/**
 * Takes an attached Discord or Google off the account `who` is, in one batch,
 * and signs every other browser out of it. Kith's own rather than the kit's
 * `detach`, so the person's row lets go of the Discord with it: they are again
 * who their account says, with nobody to DM (as `welcomeStandIn`), and a
 * server that Discord was let in to asks again for the next. False when it is
 * their last way in, or came off already.
 */
export async function detachSignIn(
  env: Env,
  who: SignIns,
  method: Method,
  cookieHeader: string | undefined,
  now: Date
): Promise<boolean> {
  const { accounts, sessions } = SIGN_IN_TABLES
  if (!who.attached.includes(method)) return false
  const [column, other] =
    method === 'discord' ? ['linked_discord_id', 'google_id'] : ['google_id', 'discord_id']
  // Google's address goes with it: what is left is the one the account signs in with, if any.
  const address = method === 'google' ? ', email = password_email' : ''
  const off = env.DB.prepare(
    `update ${accounts} set ${column} = null${address}, updated_at = ?
     where account_id = ? and ${column} is not null
       and coalesce(${other}, password_hash) is not null`
  ).bind(now.getTime(), who.account)
  const letGo = [
    // Every old id of theirs but their own came with the Discord, and is no longer them.
    env.DB.prepare('DELETE FROM person_ids WHERE user_id = ? AND old_id <> ?').bind(
      who.person,
      `${STAND_IN}${who.account}`
    ),
    env.DB.prepare(
      `UPDATE users SET discord_user_id = NULL, username = NULL, avatar = NULL, dm_state = 'closed',
         bot = 0, global_name = coalesce((SELECT name FROM ${accounts} WHERE account_id = ?2), global_name)
       WHERE discord_id = ?1`
    ).bind(who.person, who.account),
    env.DB.prepare("DELETE FROM server_requests WHERE user_id = ? AND state = 'approved'").bind(
      who.person
    )
  ]
  try {
    await env.DB.batch([
      off,
      failUnlessChanged(env),
      ...(method === 'discord' ? letGo : []),
      env.DB.prepare(`delete from ${sessions} where account_id = ? and id <> ?`).bind(
        who.account,
        await sha256Hex(readCookie(cookieHeader, SESSION_COOKIE) ?? '')
      ),
      env.DB.prepare('delete from sign_in_passes where account_id = ?').bind(who.account)
    ])
    return true
  } catch (error) {
    // Only the guard's own refusal is an answer; anything else is a failure.
    if (String(error).includes('NOT NULL constraint failed: users.discord_id')) return false
    throw error
  }
}

/** The merge offer, kept signed for ten minutes: which account, which Discord. */
export async function mergeCookie(
  env: Env,
  accountId: string,
  discordId: DiscordId,
  now: Date
): Promise<string> {
  const payload = `${accountId}.${discordId}.${Math.floor(now.getTime() / 1000) + SECONDS}`
  return cookie(`${MERGE_COOKIE}=${payload}.${await sign(env, 'merge', payload)}`, SECONDS)
}

export async function readMergeCookie(
  env: Env,
  cookieHeader: string | undefined,
  now: Date
): Promise<{ accountId: string; discordId: DiscordId } | undefined> {
  const parts = (readCookie(cookieHeader, MERGE_COOKIE) ?? '').split('.')
  if (parts.length !== 4) return undefined
  const [accountId, discordId, expiresAt, signature] = parts as [string, string, string, string]
  if (!/^[0-9a-f-]+$/.test(accountId) || !/^\d+$/.test(discordId) || !/^\d+$/.test(expiresAt))
    return undefined
  if (!(await verify(env, 'merge', `${accountId}.${discordId}.${expiresAt}`, signature)))
    return undefined
  if (Number(expiresAt) <= Math.floor(now.getTime() / 1000)) return undefined
  return { accountId, discordId: discordId as DiscordId }
}
