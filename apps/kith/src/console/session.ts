import type { Env } from '../env.ts'
import { eq, or, type SQL, sql } from 'drizzle-orm'
import {
  type SignInTables,
  accountIdOf,
  closeSession,
  discordAvatar,
  forgetAccount,
  sha256Hex,
  openSession,
  SESSION_MS,
  saveAccount
} from '@kithtown/worker/auth'
import { d1Sql } from '@kithtown/worker/d1'
import { db, schema } from '../db/index.ts'
import { discordOf, mintFeedToken, namedAsStandIn, WELCOME } from '../db/users.ts'
import { ACCOUNT_ID, accountIdIn, type DiscordId, type PersonId, STAND_IN } from '../people.ts'
import { SESSION_COOKIE, readCookie } from './cookies.ts'

/**
 * Who is asking: the kit's sign-in (`@kithtown/worker/auth`), as every site
 * keeps it. The cookie holds a random token and D1 only its SHA-256, in the kit's
 * tables under Kith's names: Kith's own `sessions` are game sessions.

 */
export const SIGN_IN_TABLES: SignInTables = {
  accounts: 'sign_in_accounts',
  sessions: 'sign_in_sessions'
}

export interface ConsoleSession {
  /** The person: Kith keys everything they have by it. */
  userId: PersonId
}

/**
 * A kit session that stands, and whose person Kith still holds (their row as
 * well as the session), with its id and expiry; one query. An account switched
 * off (`src/privacy/switch-off.ts`) is signed out of Kith.town itself, and
 * stands only where `evenOff` asks.
 */
async function standing(
  env: Env,
  token: string,
  now: Date,
  evenOff = false
): Promise<{ id: string; person: PersonId; expiresAt: number } | undefined> {
  const { accounts, sessions } = SIGN_IN_TABLES
  const id = await sha256Hex(token)
  const row = await sqlOf(env).first<{ person: PersonId; expires_at: number }>(
    `select users.discord_id as person, ${sessions}.expires_at from ${sessions}
     join ${accounts} on ${accounts}.account_id = ${sessions}.account_id
     join users on ${IS_PERSON}
     where ${sessions}.id = ? and ${sessions}.expires_at > ?${evenOff ? '' : ' and users.off_at is null'}`,
    id,
    now.getTime()
  )
  return row ? { id, person: row.person, expiresAt: row.expires_at } : undefined
}

/**
 * The sign-in accounts of a person: every one that signs in as their Discord
 * (its own, and one born by email that attached it), or a stand-in's own.
 * `discordId` is theirs (`discordOf`), read before their row goes.
 */
export const signInAccountOf = (person: PersonId, discordId: DiscordId | null): SQL =>
  discordId === null
    ? eq(schema.signInAccounts.accountId, accountIdIn(person))
    : (or(
        eq(schema.signInAccounts.discordId, discordId),
        eq(schema.signInAccounts.linkedDiscordId, discordId)
      ) as SQL)

const { accounts: ACCOUNTS } = SIGN_IN_TABLES
/** The Discord a sign-in account is: the one it was born with, or attached. */
const DISCORD_OF_SIGN_IN = `coalesce(${ACCOUNTS}.discord_id, ${ACCOUNTS}.linked_discord_id)`

/**
 * The id a sign-in account with no Discord goes by, as SQL: its own, or the
 * stand-in's a person made by the release before #360's conversion still has.
 */
const OWN_PERSON = `coalesce((select users.discord_id from users
    where users.discord_id in (${ACCOUNTS}.account_id, '${STAND_IN}' || ${ACCOUNTS}.account_id)
    order by length(users.discord_id) limit 1), ${ACCOUNTS}.account_id)`

/**
 * The person a sign-in account is, as SQL: whoever has its Discord, the id
 * that stands for them where Kith holds no row yet (`personIdFor`), or its
 * own. Written out in full, so no column is read off the wrong table.
 */
export const personOfSignIn: SQL<PersonId> = sql.raw(
  `coalesce((select users.discord_id from users where users.discord_user_id = ${DISCORD_OF_SIGN_IN}),
    ${DISCORD_OF_SIGN_IN}, ${OWN_PERSON})`
) as SQL<PersonId>

/** SQL joining `users` to the sign-in account that is them. */
const IS_PERSON = `(users.discord_user_id = ${DISCORD_OF_SIGN_IN}
  or (${DISCORD_OF_SIGN_IN} is null and users.discord_id = ${OWN_PERSON}))`

/** The person a sign-in account is ({@link personOfSignIn}), or undefined for no such account. */
export async function personOfAccount(env: Env, accountId: string): Promise<PersonId | undefined> {
  const row = await db(env)
    .select({ person: personOfSignIn })
    .from(schema.signInAccounts)
    .where(eq(schema.signInAccounts.accountId, accountId))
    .get()
  return typeof row?.person === 'string' ? row.person : undefined
}

/**
 * The users row for a person born by email or Google, made on their first
 * visit with the name they signed up with, once their address is confirmed
 * (anyone can sign up with an address they do not own). One statement reads
 * the session and writes the row, so a Delete my data that runs meanwhile
 * cannot be undone by it: with the sign-in gone, no row comes back. What a game
 * site made for them before is theirs with it (`namedAsStandIn`).
 */
async function welcomeStandIn(env: Env, token: string, now: Date): Promise<void> {
  const { accounts, sessions } = SIGN_IN_TABLES
  const id = await sha256Hex(token)
  const theirs = `from ${sessions}
     join ${accounts} on ${accounts}.account_id = ${sessions}.account_id
     where ${sessions}.id = ? and ${sessions}.expires_at > ? and ${accounts}.discord_id is null
       and ${accounts}.linked_discord_id is null
       and (${accounts}.password_email is null or ${accounts}.email_verified_at is not null)`
  const account = await sqlOf(env).first<{ id: PersonId }>(
    `select ${accounts}.account_id as id ${theirs}`,
    id,
    now.getTime()
  )
  if (!account) return
  await env.DB.batch([
    env.DB.prepare(
      `${WELCOME} select ${OWN_PERSON}, null, ${accounts}.name, ?, 'closed', 0 ${theirs}
       on conflict do nothing`
    ).bind(mintFeedToken(), id, now.getTime()),
    ...namedAsStandIn(env, account.id)
  ])
}

/**
 * Who the cookie's session is, an account switched off included: it still signs
 * them in to the game sites, whose accounts stay.
 */
export async function anySession(
  env: Env,
  cookieHeader: string | undefined,
  now: Date
): Promise<PersonId | undefined> {
  const raw = readCookie(cookieHeader, SESSION_COOKIE)
  if (!raw || !KIT_TOKEN.test(raw)) return undefined
  return (await standing(env, raw, now, true))?.person
}

/**
 * Whether the cookie's session stands for an account born by email or Google:
 * no Discord of its own, so no users row and none of Kith's pages, but the
 * central account a game site's player signs in with (Sign in with Kith).
 */
export async function centralOnlySession(
  env: Env,
  cookieHeader: string | undefined,
  now: Date
): Promise<boolean> {
  const raw = readCookie(cookieHeader, SESSION_COOKIE)
  if (!raw || !KIT_TOKEN.test(raw)) return false
  return (await centralStanding(env, raw, now)) !== undefined
}

/**
 * Whether the cookie's session stands for an account born by email whose
 * address is not confirmed yet: no game site gets a pass for it until it is.
 */
export async function unconfirmedSession(
  env: Env,
  cookieHeader: string | undefined,
  now: Date
): Promise<boolean> {
  const raw = readCookie(cookieHeader, SESSION_COOKIE)
  if (!raw || !KIT_TOKEN.test(raw)) return false
  const { accounts, sessions } = SIGN_IN_TABLES
  const row = await sqlOf(env).first<{ n: number }>(
    `select 1 as n from ${sessions}
     join ${accounts} on ${accounts}.account_id = ${sessions}.account_id
     where ${sessions}.id = ? and ${sessions}.expires_at > ? and ${accounts}.discord_id is null
       and ${accounts}.password_email is not null and ${accounts}.email_verified_at is null`,
    await sha256Hex(raw),
    now.getTime()
  )
  return row !== null
}

/** {@link standing} for an account born by email or Google (no Discord of its own). */
async function centralStanding(
  env: Env,
  token: string,
  now: Date
): Promise<{ id: string; expiresAt: number } | undefined> {
  const { accounts, sessions } = SIGN_IN_TABLES
  const id = await sha256Hex(token)
  const row = await sqlOf(env).first<{ expires_at: number }>(
    `select ${sessions}.expires_at from ${sessions}
     join ${accounts} on ${accounts}.account_id = ${sessions}.account_id
     where ${sessions}.id = ? and ${sessions}.expires_at > ? and ${accounts}.discord_id is null`,
    id,
    now.getTime()
  )
  return row ? { id, expiresAt: row.expires_at } : undefined
}

/** A kit session's token: 32 random bytes, hex. Anything else is no session. */
const KIT_TOKEN = /^[0-9a-f]{64}$/

const sqlOf = (env: Env) => d1Sql(env.DB)

/** The session's cookie, for as long as a kit session lasts. */
export function kitSessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}`
}

export async function sessionFrom(
  env: Env,
  cookieHeader: string | undefined,
  now: Date
): Promise<ConsoleSession | undefined> {
  const raw = readCookie(cookieHeader, SESSION_COOKIE)
  if (!raw || !KIT_TOKEN.test(raw)) return undefined
  // Never renews: only the middleware, which sets the cookie again, may. And
  // only while Kith still holds the person: their row, as well as the session.
  const found =
    (await standing(env, raw, now)) ??
    (await welcomeStandIn(env, raw, now).then(() => standing(env, raw, now)))
  return found ? { userId: found.person } : undefined
}

/**
 * A kit session opened for this person, who has a Discord: its token, for the cookie. The
 * account is the kit's, found by the Discord id (made on its first sign-in);
 * its name and avatar come from Kith's own row for them, when there is one.
 *
 * A Discord attached to an account born by email or Google opens that account,
 * not one of its own beside it: a game site keeps their characters under it,
 * and a new password signs this browser out with the rest. Only where the
 * Discord had an account first (two people merged) does it go on opening that
 * one, which is where the sites keep what was made with it.
 *
 * Undefined when the Discord came off that account, or it was deleted, meanwhile.
 */
export async function openKithSession(
  env: Env,
  userId: PersonId,
  now: Date
): Promise<string | undefined> {
  const { accountId, attached } = await kithAccount(env, userId, now)
  const token = await openSession(sqlOf(env), accountId, now.getTime(), SIGN_IN_TABLES)
  // Taken off as this was opening: the sessions it had were closed, so this one is too.
  if (attached !== undefined && (await attachedTo(env, attached)) !== accountId) {
    await closeSession(sqlOf(env), token, SIGN_IN_TABLES)
    return undefined
  }
  return token
}

/** The account born by email or Google that has this Discord attached, if any. */
const attachedTo = async (env: Env, discordId: DiscordId): Promise<string | undefined> =>
  (
    await db(env)
      .select({ id: schema.signInAccounts.accountId })
      .from(schema.signInAccounts)
      .where(eq(schema.signInAccounts.linkedDiscordId, discordId))
      .get()
  )?.id

/** Whether a new sign-in account may have this person's id. */
export const freeAccountId = async (env: Env, userId: PersonId): Promise<boolean> =>
  ACCOUNT_ID.test(userId) &&
  !(await db(env)
    .select({ id: schema.signInAccounts.accountId })
    .from(schema.signInAccounts)
    .where(eq(schema.signInAccounts.accountId, userId))
    .get())

/**
 * The person's sign-in account, made or brought up to date from their users
 * row, or the one that has their Discord attached (`attached`), left as it is.
 */
async function kithAccount(
  env: Env,
  userId: PersonId,
  now: Date
): Promise<{ accountId: string; attached?: DiscordId }> {
  const sql = sqlOf(env)
  const at = now.getTime()
  const discordId = await discordOf(env, userId)
  // Only Discord's sign-in opens one here: email and Google go through the kit's own.
  if (discordId === null) throw new Error('no Discord to sign in with')
  const known = await accountIdOf(sql, discordId, undefined, SIGN_IN_TABLES)
  if (known === null) {
    // Its name and picture stay its own.
    const theirs = await attachedTo(env, discordId)
    if (theirs !== undefined) return { accountId: theirs, attached: discordId }
  }
  const who = await db(env)
    .select({
      username: schema.users.username,
      globalName: schema.users.globalName,
      avatar: schema.users.avatar
    })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .get()
  const save = (accountId: string) =>
    saveAccount(
      sql,
      {
        accountId,
        discordId,
        name: who?.globalName ?? who?.username ?? null,
        // Discord's own picture, or the default it draws (which needs a real, numeric id).
        avatarUrl:
          who?.avatar || /^\d+$/.test(discordId)
            ? discordAvatar({
                id: discordId,
                username: who?.username ?? '',
                avatar: who?.avatar ?? null
              })
            : null,
        email: null
      },
      at,
      true,
      SIGN_IN_TABLES
    )
  // Their own id, unless some other account has it (an email's they took this Discord off).
  let accountId = known ?? ((await freeAccountId(env, userId)) ? userId : crypto.randomUUID())
  try {
    await save(accountId)
  } catch (error) {
    // Two first sign-ins at once (two tabs): the other made the account.
    const made =
      known === null ? await accountIdOf(sql, discordId, undefined, SIGN_IN_TABLES) : null
    if (made === null) throw error
    accountId = made
    await save(accountId)
  }
  if (known === null) {
    // Attached to another account while this one was being made: that one wins.
    const theirs = await attachedTo(env, discordId)
    if (theirs !== undefined) {
      await forgetAccount(sql, accountId, SIGN_IN_TABLES)
      return { accountId: theirs, attached: discordId }
    }
  }
  return { accountId }
}

/**
 * The session the cookie names is ended: signing out, and signing in again
 * over it (as the kit's own sign-in does).
 */
export async function endSession(env: Env, cookieHeader: string | undefined): Promise<void> {
  const raw = readCookie(cookieHeader, SESSION_COOKIE)
  if (!raw || !KIT_TOKEN.test(raw)) return
  const id = await sha256Hex(raw)
  await env.DB.prepare(`delete from ${SIGN_IN_TABLES.sessions} where id = ?`).bind(id).run()
}

/**
 * The cookie this request's session should leave with, or undefined: a kit
 * session in its second half is renewed for another full term, as the kit
 * renews, so somebody who keeps coming back is never asked to sign in again.
 */
export async function renewSession(
  env: Env,
  cookieHeader: string | undefined,
  now: Date
): Promise<string | undefined> {
  const raw = readCookie(cookieHeader, SESSION_COOKIE)
  if (!raw || !KIT_TOKEN.test(raw)) return undefined
  // Only while it stands: Kith's own person, or an account born by email or
  // Google, which has no users row but signs in to the game sites.
  const found = (await standing(env, raw, now)) ?? (await centralStanding(env, raw, now))
  if (!found || found.expiresAt - now.getTime() >= SESSION_MS / 2) return undefined
  await sqlOf(env).run(
    `update ${SIGN_IN_TABLES.sessions} set expires_at = ? where id = ?`,
    now.getTime() + SESSION_MS,
    found.id
  )
  return kitSessionCookie(raw)
}

/**
 * The session's token if Kith still holds the person once it is open, or
 * undefined with the session closed: a Delete my data that ran while it was
 * being opened would otherwise leave them signed in to nothing.
 */
export async function stillHeld(
  env: Env,
  userId: PersonId,
  token: string | undefined
): Promise<string | undefined> {
  if (token === undefined) return undefined
  const known = await db(env)
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .get()
  if (known) return token
  // The account this session is of, and every session it has: only the Discord's
  // own. One it is attached to is somebody still (merged into them meanwhile).
  const session = await db(env)
    .select({ accountId: schema.signInSessions.accountId, born: schema.signInAccounts.discordId })
    .from(schema.signInSessions)
    .innerJoin(
      schema.signInAccounts,
      eq(schema.signInAccounts.accountId, schema.signInSessions.accountId)
    )
    .where(eq(schema.signInSessions.id, await sha256Hex(token)))
    .get()
  if (session?.born != null) await forgetAccount(sqlOf(env), session.accountId, SIGN_IN_TABLES)
  else await closeSession(sqlOf(env), token, SIGN_IN_TABLES)
  return undefined
}
