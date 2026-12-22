import type { Env } from '../env.ts'
import { movePerson } from '../people-move.ts'
import { type DiscordId, STAND_IN } from '../people.ts'
import { personOfDiscord } from '../db/users.ts'
import { readCookie, SESSION_COOKIE, sign, verify } from './cookies.ts'
import { SIGN_IN_TABLES } from './session.ts'
import { sha256Hex } from '@kithtown/worker/auth'

/**
 * Attaching Discord to an account born by email or Google (Account, "Attach
 * Discord"), through Kith's own Discord sign-in. The account then signs in as
 * that Discord: everything Kith holds for its stand-in (`account:<id>`) moves
 * onto the person that Discord is. When Kith already knows that Discord as somebody (they
 * signed in with it before), the two are merged only once they say so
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
  if (await known(env, discordId)) return 'merge'
  return join(env, accountId, discordId, false)
}

const takenElsewhere = async (env: Env, accountId: string, discordId: DiscordId) =>
  (await env.DB.prepare(
    `select 1 as n from ${SIGN_IN_TABLES.accounts} where linked_discord_id = ? and account_id <> ?`
  )
    .bind(discordId, accountId)
    .first()) !== null

const known = async (env: Env, discordId: DiscordId) =>
  (await env.DB.prepare('select 1 as n from users where discord_user_id = ?')
    .bind(discordId)
    .first()) !== null

/**
 * Attaches and moves, in one batch: the account then signs in as the
 * Discord, with everything its stand-in held, merged into who Kith knew that
 * Discord as when `merge` (they said yes). Nothing changes when the account
 * got a Discord meanwhile (another tab), when another account attached that
 * Discord first (`taken`), or when Kith came to know that Discord as somebody
 * on the way (`merge`: offered, never done unasked).
 *
 * A new password later takes the attachment off again (the kit's `shutOut`:
 * whoever attached it may be who is being shut out). What moved stays with
 * the Discord; the account starts again as a stand-in, and attaching once
 * more offers to merge.
 */
export async function join(
  env: Env,
  accountId: string,
  discordId: DiscordId,
  merge: boolean
): Promise<Attached> {
  try {
    const to = await personOfDiscord(env, discordId)
    await movePerson(env, `${STAND_IN}${accountId}`, to, discordId, merge, [
      env.DB.prepare(
        `update ${SIGN_IN_TABLES.accounts} set linked_discord_id = ?
         where account_id = ? and discord_id is null and linked_discord_id is null`
      ).bind(discordId, accountId),
      // No row changed (a Discord came meanwhile): the batch fails here, as
      // the key cannot be null.
      env.DB.prepare('INSERT INTO users (discord_id) SELECT NULL WHERE changes() = 0')
    ])
    return 'attached'
  } catch (error) {
    if (await takenElsewhere(env, accountId, discordId)) return 'taken'
    if (!merge && (await known(env, discordId))) return 'merge'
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
