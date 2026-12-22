/** Accounts and sessions, in a site's D1 database (`SIGN_IN_SQL` from `@kithtown/worker/d1`). */

import type { Sql } from '../d1/sql'
import { randomToken, sha256Hex } from './crypto'
import { renewSession } from './renew'

/** How an account signs in, and the profile that sign-in brings. */
export interface SignIn {
  /** `null` only for a test account (`TEST_SIGN_IN_SQL`), which signs in by email. */
  discordId: string | null
  /** A test account's email; absent or `null` for a Discord one. */
  testEmail?: string | null | undefined
  name: string | null
  avatarUrl: string | null
  email: string | null
}

export interface Account extends SignIn {
  accountId: string
  /** The address it signs in with by password, where the site has `PASSWORD_SIGN_IN_SQL`'s columns and one is set. */
  passwordEmail?: string | null | undefined
  /** When a link sent to that address was opened, or `null`. */
  emailVerifiedAt?: number | null | undefined
  /** The Google account it signs in with, where the site has `GOOGLE_SIGN_IN_SQL`'s column and one is attached. */
  googleId?: string | null | undefined
  /**
   * The Discord account attached to an account born without one: it signs in
   * with it, but stays `account:<id>` to the rooms. Where the site has `LINKED_DISCORD_SQL`.
   */
  linkedDiscordId?: string | null | undefined
  /** Whether it has a password, where the site has `PASSWORD_SIGN_IN_SQL`'s columns. */
  hasPassword?: boolean | undefined
  /** The sibling account it is tied to (`<sibling>:<its account id>`), where the site has `HAND_OFF_TIE_SQL`'s column and one is tied. */
  centralId?: string | null | undefined
}

interface AccountRow {
  account_id: string
  discord_id: string | null
  /** Only where the site added the test seam's columns (`TEST_SIGN_IN_SQL`). */
  test_email?: string | null
  /** Only where the site added `PASSWORD_SIGN_IN_SQL`'s columns. */
  password_email?: string | null
  email_verified_at?: number | null
  password_hash?: string | null
  /** Only where the site added `GOOGLE_SIGN_IN_SQL`'s column. */
  google_id?: string | null
  /** Only where the site added `LINKED_DISCORD_SQL`'s column. */
  linked_discord_id?: string | null
  /** Only where the site added `HAND_OFF_TIE_SQL`'s column. */
  central_id?: string | null
  name: string | null
  avatar_url: string | null
  email: string | null
}

function accountOf(row: AccountRow): Account {
  return {
    accountId: row.account_id,
    discordId: row.discord_id,
    ...(row.test_email ? { testEmail: row.test_email } : {}),
    ...(row.password_email ? { passwordEmail: row.password_email } : {}),
    ...(row.password_email ? { emailVerifiedAt: row.email_verified_at ?? null } : {}),
    ...(row.google_id ? { googleId: row.google_id } : {}),
    ...(row.linked_discord_id ? { linkedDiscordId: row.linked_discord_id } : {}),
    ...(row.password_hash !== undefined ? { hasPassword: row.password_hash !== null } : {}),
    ...(row.central_id ? { centralId: row.central_id } : {}),
    name: row.name,
    avatarUrl: row.avatar_url,
    email: row.email
  }
}

/**
 * The two tables sign-in keeps. A site whose database already has a table of
 * either name (Kith's `sessions` are game sessions) names its own, and passes
 * them to every call here and to `AuthConfig.tables`.
 */
export interface SignInTables {
  accounts: string
  sessions: string
  /** The hand-off's passes (`HAND_OFF_SQL`). Default `sign_in_passes`. */
  passes?: string | undefined
}

/** The tables `SIGN_IN_SQL` makes. */
export const SIGN_IN_TABLES: SignInTables = { accounts: 'accounts', sessions: 'sessions' }

/** The table `HAND_OFF_SQL` makes, where a site names none. */
export const PASSES_TABLE = 'sign_in_passes'

const TABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

/** The names, checked: they are written into the SQL, so only a plain identifier passes. */
export function signInTables(tables: SignInTables = SIGN_IN_TABLES): Required<SignInTables> {
  const named = { ...tables, passes: tables.passes ?? PASSES_TABLE }
  for (const name of [named.accounts, named.sessions, named.passes])
    if (!TABLE_NAME.test(name)) throw new Error(`Not a table name: ${JSON.stringify(name)}`)
  return named
}

/** How long a session lasts; one used in its second half is renewed for as long again. */
export const SESSION_MS: number = 30 * 24 * 60 * 60 * 1000

/**
 * The `discord_id` of an account made ahead for someone who has not signed in
 * yet, under their Discord username, so what is saved for them waits until
 * their first sign-in takes it over.
 */
export const waitingFor = (username: string): string => `${WAITING}${username.trim().toLowerCase()}`

/** What an account made ahead under a username has for its Discord id, before the name. */
const WAITING = 'pending:'

/** Whether a person's name is a Discord id: not a stand-in, a test account or one made ahead. */
const isDiscordName = (name: string): boolean => /^\d{1,25}$/.test(name)

/**
 * The id of the account this Discord id signs in to, or `null` for its first.
 * Given `username`, a first sign-in takes over the account made ahead under
 * it ({@link waitingFor}). Discord usernames are unique but can change hands,
 * so a site turns this on only where that risk is accepted (`claimWaiting`).
 */
export async function accountIdOf(
  sql: Sql,
  discordId: string,
  username?: string,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<string | null> {
  const { accounts } = signInTables(tables)
  const row = await sql.first<{ account_id: string }>(
    `select account_id from ${accounts} where discord_id = ?`,
    discordId
  )
  if (row || !username) return row?.account_id ?? null
  const ahead = await sql.first<{ account_id: string }>(
    `select account_id from ${accounts} where discord_id = ?`,
    waitingFor(username)
  )
  return ahead?.account_id ?? null
}

/**
 * Saves the account under its id, its profile refreshed from the sign-in.
 * `keepEmail`: this sign-in never asked for the email, so a saved one stays.
 */
export async function saveAccount(
  sql: Sql,
  account: Account,
  now: number,
  keepEmail = false,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<void> {
  const { accounts } = signInTables(tables)
  const email = keepEmail ? `coalesce(excluded.email, ${accounts}.email)` : 'excluded.email'
  await sql.run(
    `insert into ${accounts} (account_id, discord_id, name, avatar_url, email, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?)
     on conflict (account_id) do update set
       discord_id = excluded.discord_id, name = excluded.name,
       avatar_url = excluded.avatar_url, email = ${email},
       updated_at = excluded.updated_at`,
    account.accountId,
    account.discordId,
    account.name,
    account.avatarUrl,
    account.email,
    now,
    now
  )
}

/** A test account's stored password hash, or `undefined` when there is no such account. */
export async function testSecret(
  sql: Sql,
  email: string,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<string | null | undefined> {
  const row = await sql.first<{ secret: string | null }>(
    `select secret from ${signInTables(tables).accounts} where test_email = ?`,
    email
  )
  return row === null ? undefined : row.secret
}

/** The id of the test account `email` signs in to, or `null` for its first. */
export async function testAccountIdOf(
  sql: Sql,
  email: string,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<string | null> {
  const row = await sql.first<{ account_id: string }>(
    `select account_id from ${signInTables(tables).accounts} where test_email = ?`,
    email
  )
  return row?.account_id ?? null
}

/** Saves a test account: no Discord id, its email and the password's hash (kept once set). */
export async function saveTestAccount(
  sql: Sql,
  account: { accountId: string; email: string; secret: string },
  now: number,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<void> {
  const { accounts } = signInTables(tables)
  await sql.run(
    `insert into ${accounts}
       (account_id, discord_id, test_email, name, avatar_url, email, secret, created_at, updated_at)
     values (?, null, ?, null, null, ?, ?, ?, ?)
     on conflict (account_id) do update set
       secret = coalesce(${accounts}.secret, excluded.secret), updated_at = excluded.updated_at`,
    account.accountId,
    account.email,
    account.email,
    account.secret,
    now,
    now
  )
}

/** A new session for the account: the cookie's token. Its expired sessions go. */
export async function openSession(
  sql: Sql,
  accountId: string,
  now: number,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<string> {
  const { sessions } = signInTables(tables)
  const token = randomToken()
  await sql.run(`delete from ${sessions} where account_id = ? and expires_at <= ?`, accountId, now)
  await sql.run(
    `insert into ${sessions} (id, account_id, expires_at) values (?, ?, ?)`,
    await sha256Hex(token),
    accountId,
    now + SESSION_MS
  )
  return token
}

export interface Session {
  account: Account
  /** Whether this read renewed it, so the cookie is set again. */
  renewed: boolean
}

/**
 * The live session the token names, `null` if none. With `renew`, one in its
 * second half is renewed: only a caller that sets the cookie again may renew,
 * or the database outlives the cookie.
 */
export async function readSession(
  sql: Sql,
  token: string,
  now: number,
  renew = true,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<Session | null> {
  const { accounts, sessions } = signInTables(tables)
  const id = await sha256Hex(token)
  const row = await sql.first<AccountRow & { expires_at: number }>(
    `select ${accounts}.*, ${sessions}.expires_at from ${sessions}
     join ${accounts} on ${accounts}.account_id = ${sessions}.account_id
     where ${sessions}.id = ? and ${sessions}.expires_at > ?`,
    id,
    now
  )
  if (row === null) return null
  const due = renew && row.expires_at - now < SESSION_MS / 2
  const renewed = due && (await renewSession(sql, sessions, id, now + SESSION_MS))
  return { account: accountOf(row), renewed }
}

export async function closeSession(
  sql: Sql,
  token: string,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<void> {
  const { sessions } = signInTables(tables)
  await sql.run(`delete from ${sessions} where id = ?`, await sha256Hex(token))
}

/**
 * The account's sign-in and every session it has, gone. What the site saved
 * for the account is the site's to delete first (`AuthConfig.removeAccount`).
 */
export async function forgetAccount(
  sql: Sql,
  accountId: string,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<void> {
  const { accounts, sessions } = signInTables(tables)
  // Sessions first, so a `sessions` table declared without `on delete cascade` never blocks it.
  await sql.run(`delete from ${sessions} where account_id = ?`, accountId)
  await sql.run(`delete from ${accounts} where account_id = ?`, accountId)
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

/** The account with this id, or `null`. */
export async function accountById(
  sql: Sql,
  accountId: string,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<Account | null> {
  const row = await sql.first<AccountRow>(
    `select * from ${signInTables(tables).accounts} where account_id = ?`,
    accountId
  )
  return row === null ? null : accountOf(row)
}

/** How long a hand-off's pass stands: one browser redirect and one Worker's fetch. */
export const PASS_MS: number = 60 * 1000

/** A pass one site gives another: whose it is, for which site, and the PKCE challenge it is bound to. */
export interface Pass {
  accountId: string
  /** The sibling site's name it was given for. */
  audience: string
  /** The SHA-256 (hex) of the verifier the sibling must show to redeem it. */
  challenge: string
}

/**
 * A pass for the account: its code, for the redirect. Only the code's SHA-256
 * is kept, so a read of the database redeems nothing. Expired passes go.
 */
export async function issuePass(
  sql: Sql,
  pass: Pass,
  now: number,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<string> {
  const { passes } = signInTables(tables)
  const code = randomToken()
  await sql.run(`delete from ${passes} where expires_at <= ?`, now)
  await sql.run(
    `insert into ${passes} (id, account_id, audience, challenge, expires_at) values (?, ?, ?, ?, ?)`,
    await sha256Hex(code),
    pass.accountId,
    pass.audience,
    pass.challenge,
    now + PASS_MS
  )
  return code
}

/**
 * The pass the code names, spent: deleted in the same statement that reads it,
 * so two redemptions of one code can never both succeed. `null` for no such
 * pass or an expired one.
 */
export async function redeemPass(
  sql: Sql,
  code: string,
  now: number,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<Pass | null> {
  const { passes } = signInTables(tables)
  const row = await sql.first<{
    account_id: string
    audience: string
    challenge: string
    expires_at: number
  }>(
    `delete from ${passes} where id = ? returning account_id, audience, challenge, expires_at`,
    await sha256Hex(code)
  )
  if (row === null || row.expires_at <= now) return null
  return { accountId: row.account_id, audience: row.audience, challenge: row.challenge }
}

/**
 * The account tied to a sibling site's account (`HAND_OFF_TIE_SQL`'s
 * `central_id`, `<sibling>:<its account id>`), or `null`.
 */
export async function accountIdOfCentral(
  sql: Sql,
  centralId: string,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<string | null> {
  const row = await sql.first<{ account_id: string }>(
    `select account_id from ${signInTables(tables).accounts} where central_id = ?`,
    centralId
  )
  return row?.account_id ?? null
}

/** Ties the account to a sibling's account, in place of any earlier tie of either. */
export async function tieAccount(
  sql: Sql,
  accountId: string,
  centralId: string,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<void> {
  const { accounts } = signInTables(tables)
  await sql.run(
    `update ${accounts} set central_id = null where central_id = ? and account_id <> ?`,
    centralId,
    accountId
  )
  await sql.run(`update ${accounts} set central_id = ? where account_id = ?`, centralId, accountId)
}

/** The name and avatar a hand-off brought, where it brought them: a blank never wipes a saved one. */
export async function refreshProfile(
  sql: Sql,
  accountId: string,
  profile: { name: string | null; avatarUrl: string | null },
  now: number,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<void> {
  await sql.run(
    `update ${signInTables(tables).accounts} set name = coalesce(?, name),
       avatar_url = coalesce(?, avatar_url), updated_at = ? where account_id = ?`,
    profile.name,
    profile.avatarUrl,
    now,
    accountId
  )
}

/** A new account, made by a first hand-off and tied to the sibling's account. */
export async function saveTiedAccount(
  sql: Sql,
  account: {
    accountId: string
    centralId: string
    discordId: string | null
    name: string | null
    avatarUrl: string | null
  },
  now: number,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<void> {
  const { accounts } = signInTables(tables)
  await sql.run(
    `insert into ${accounts}
       (account_id, discord_id, central_id, name, avatar_url, email, created_at, updated_at)
     values (?, ?, ?, ?, ?, null, ?, ?)`,
    account.accountId,
    account.discordId,
    account.centralId,
    account.name,
    account.avatarUrl,
    now,
    now
  )
}

/** How an account with no Discord is named to the rooms: `account:` and an id. */
export const ACCOUNT_SUBJECT = 'account:'

/**
 * The person the rooms name an account with no Discord, tied to the central
 * site's account `centralId` (`<central>:<its account id>`): the central
 * site's own name for it, `account:<its account id>`, so a person is one and
 * the same on both. `null` for a tie to any other site.
 */
export function centralPersonOf(centralId: string, central: string): string | null {
  return centralId.startsWith(`${central}:`)
    ? `${ACCOUNT_SUBJECT}${centralId.slice(central.length + 1)}`
    : null
}

/**
 * A site's hand-off as the person helpers read it (`HandOffConfig`): they name
 * people as the central site does, so only a site with `centralNames` on, and
 * the site it trusts, may use them.
 */
export interface CentralNaming {
  trusts?: string | undefined
  centralNames?: boolean | undefined
}

/** The central site's name, or a throw: a site's sign-in would name people otherwise. */
function centralOf(handOff: CentralNaming): string {
  if (!handOff.centralNames || !handOff.trusts)
    throw new Error('Needs handOff.centralNames and handOff.trusts: sign-in names people otherwise')
  return handOff.trusts
}

/** How a test account (no Discord) is named to the rooms: `test:` and its email's SHA-256. */
export const TEST_SUBJECT = 'test:'

/**
 * The rooms' name for an account: its Discord id, a test account's stand-in,
 * or `account:<id>`. One tied to the central site's account (`central`, on a
 * site that takes hand-offs) names that one's id, as the central site does, so
 * the person is one and the same on both.
 */
export async function personOfAccount(a: Account, central?: string): Promise<string> {
  if (a.discordId !== null) return a.discordId
  if (a.testEmail) return `${TEST_SUBJECT}${await sha256Hex(a.testEmail)}`
  const tied = central === undefined || !a.centralId ? null : centralPersonOf(a.centralId, central)
  return tied ?? `${ACCOUNT_SUBJECT}${a.accountId}`
}

/**
 * The id of the account here that the rooms name `person`, or `null`: for a
 * Discord id, the account it signs in to (attached to one born without it
 * first, as sign-in finds it); for `account:<id>`, the account tied to the
 * central site's account `<id>`, else one born here without Discord under that
 * id. Given several names for one person, a tie's (`account:`) first, as
 * their hand-off finds it, then the rest in order. For a site whose hand-off
 * names people as the central site does: `handOff` is its `HandOffConfig`, with `centralNames` on. On a site that takes hand-offs from `central` (Sign in with Kith: `kith`).
 */
export async function accountIdOfPerson(
  sql: Sql,
  person: string | readonly string[],
  handOff: CentralNaming,
  tables: SignInTables = SIGN_IN_TABLES,
  /** No longer read: kept so `username` stays where callers pass it. */
  _now: number = Date.now(),
  /** Their Discord username, only where the site sets `claimWaiting`: an account made ahead under it is theirs ({@link waitingFor}). */
  username?: string
): Promise<string | null> {
  const central = centralOf(handOff)
  const names = typeof person === 'string' ? [person] : person
  // A tie first, as a hand-off finds it: their Sign in with Kith lands there.
  const ordered = [
    ...names.filter(name => name.startsWith(ACCOUNT_SUBJECT)),
    ...names.filter(name => !name.startsWith(ACCOUNT_SUBJECT))
  ]
  for (const name of ordered) {
    const found = await accountIdOfName(sql, name, central, tables, username)
    if (found !== null) return found
  }
  return null
}

async function accountIdOfName(
  sql: Sql,
  person: string,
  central: string,
  tables: SignInTables,
  username: string | undefined
): Promise<string | null> {
  if (!person.startsWith(ACCOUNT_SUBJECT)) {
    if (person === '' || person.startsWith(TEST_SUBJECT)) return null
    // Attached to an account born without it: that account is theirs, as Discord sign-in finds it.
    const linked = await linkedAccountIdOf(sql, person, tables).catch((error: unknown) => {
      if (/no such column/i.test(String(error))) return null
      throw error
    })
    if (linked !== null) return linked
    return accountIdOf(sql, person, username, tables)
  }
  const id = person.slice(ACCOUNT_SUBJECT.length)
  if (id === '') return null
  const tied = await accountIdOfCentral(sql, `${central}:${id}`, tables)
  if (tied !== null) return tied
  const own = await sql.first<{ account_id: string }>(
    `select account_id from ${signInTables(tables).accounts}
     where account_id = ? and discord_id is null and central_id is null`,
    id
  )
  return own?.account_id ?? null
}

/**
 * The account here for a person the central site names, and the rooms' name
 * for it: found by any of `names` (Kith's name first, then its older ones), or
 * made ahead under the first, as their first visit would make it, before they
 * ever sign in here (given their Discord `username`, which a site passes only
 * where it sets `claimWaiting`, one made ahead under it is theirs): by Discord id, or for `account:<id>`, tied to the central
 * site's account `<id>`, which their first hand-off then signs in to. Two made
 * at once: the first stands. Refuses a test account's name, which only its own
 * sign-in makes. `handOff` is the site's `HandOffConfig`, with `centralNames` on.
 */
export async function accountForPerson(
  sql: Sql,
  names: string | readonly string[],
  profile: { name: string | null; avatarUrl: string | null; username?: string | undefined },
  now: number,
  handOff: CentralNaming,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<{ accountId: string; person: string }> {
  const central = centralOf(handOff)
  const all = typeof names === 'string' ? [names] : names
  const { username, ...saved } = profile
  const found = async (): Promise<{ accountId: string; person: string } | null> => {
    const accountId = await accountIdOfPerson(sql, all, handOff, tables, now, username)
    if (accountId === null) return null
    const account = await accountById(sql, accountId, tables)
    if (account === null) return null
    // Made ahead under their username: theirs, claimed now by the Discord id, so every later look finds it.
    const claimed = account.discordId?.startsWith(WAITING) ? all.find(isDiscordName) : undefined
    if (claimed !== undefined) {
      await sql.run(
        `update ${signInTables(tables).accounts} set discord_id = ?, updated_at = ?
         where account_id = ? and discord_id = ?`,
        claimed,
        now,
        accountId,
        account.discordId
      )
      return { accountId, person: claimed }
    }
    return { accountId, person: await personOfAccount(account, central) }
  }
  const known = await found()
  if (known !== null) return known
  const first = all[0]
  if (first === undefined || first === '' || first.startsWith(TEST_SUBJECT))
    throw new Error('No person to make an account for')
  const accountId = crypto.randomUUID()
  try {
    if (first.startsWith(ACCOUNT_SUBJECT))
      await saveTiedAccount(
        sql,
        {
          accountId,
          centralId: `${central}:${first.slice(ACCOUNT_SUBJECT.length)}`,
          discordId: null,
          ...saved
        },
        now,
        tables
      )
    else
      await saveAccount(
        sql,
        { accountId, discordId: first, email: null, ...saved },
        now,
        false,
        tables
      )
    return { accountId, person: first }
  } catch (error) {
    const made = await found()
    if (made === null) throw error
    return made
  }
}

/** The sign-in a provider brings, attached to an account: a column of `accounts`. */
export type LinkColumn = 'linked_discord_id' | 'google_id'

/**
 * What attaching a sign-in to an account came to. `waiting`: an account was
 * made ahead under this Discord username (`waitingFor`, on a `claimWaiting`
 * site), so the player signs in with Discord to take it over instead.
 */
export type Attached = 'attached' | 'already' | 'taken' | 'has-other' | 'waiting' | 'failed'

/** The account a Discord id signs in to through `linked_discord_id`, or `null`. */
export async function linkedAccountIdOf(
  sql: Sql,
  discordId: string,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<string | null> {
  const row = await sql.first<{ account_id: string }>(
    `select account_id from ${signInTables(tables).accounts} where linked_discord_id = ?`,
    discordId
  )
  return row?.account_id ?? null
}

/**
 * Attaches a provider's id to the account, which must hold none of that kind:
 * `taken` when another account signs in with it, `has-other` when this one
 * already signs in with a different one. Never merges two accounts, and never
 * changes who the account is to the rooms: Discord attached to an account born
 * without it goes in `linked_discord_id`, not `discord_id`.
 */
export async function attachSignIn(
  sql: Sql,
  column: LinkColumn,
  accountId: string,
  id: string,
  now: number,
  tables: SignInTables = SIGN_IN_TABLES,
  waitingUnder?: string
): Promise<Attached> {
  const { accounts } = signInTables(tables)
  // A Discord id signs in through either column, so both are searched.
  const where =
    column === 'linked_discord_id' ? 'discord_id = ? or linked_discord_id = ?' : 'google_id = ?'
  const ownerOf = async (): Promise<string | null> =>
    (
      await sql.first<{ account_id: string }>(
        `select account_id from ${accounts} where ${where}`,
        ...(column === 'linked_discord_id' ? [id, id] : [id])
      )
    )?.account_id ?? null
  const owner = await ownerOf()
  if (owner !== null) return owner === accountId ? 'already' : 'taken'
  if (waitingUnder !== undefined) {
    const ahead = await sql.first<{ account_id: string }>(
      `select account_id from ${accounts} where discord_id = ?`,
      waitingFor(waitingUnder)
    )
    if (ahead !== null && ahead.account_id !== accountId) return 'waiting'
  }
  let written: { account_id: string } | null
  try {
    // Only while the column is still empty: a second tab cannot replace the first's.
    // Nor while an account born with this Discord appeared since the check above.
    written = await sql.first<{ account_id: string }>(
      `update ${accounts} set ${column} = ?, updated_at = ?
       where account_id = ? and ${column} is null${
         column === 'linked_discord_id'
           ? ` and not exists (select 1 from ${accounts} where discord_id = ?)`
           : ''
       }
       returning account_id`,
      id,
      now,
      accountId,
      ...(column === 'linked_discord_id' ? [id] : [])
    )
  } catch (error) {
    // Another account took it in the meantime: the unique index refused. Anything else is real.
    if (!/unique/i.test(String(error))) throw error
    written = null
  }
  if (written !== null) return 'attached'
  const won = await ownerOf()
  return won === null ? 'has-other' : won === accountId ? 'already' : 'taken'
}

/** The id of the account a Google account signs in to, or `null` for its first. */
export async function googleAccountIdOf(
  sql: Sql,
  googleId: string,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<string | null> {
  const row = await sql.first<{ account_id: string }>(
    `select account_id from ${signInTables(tables).accounts} where google_id = ?`,
    googleId
  )
  return row?.account_id ?? null
}

/**
 * A Google sign-in's profile, saved: a new account the first time; after, its
 * picture follows Google's (the old address stops working), while its name and
 * email stay as first saved.
 */
export async function saveGoogleAccount(
  sql: Sql,
  account: {
    accountId: string
    googleId: string
    name: string | null
    avatarUrl: string | null
    email: string | null
  },
  now: number,
  tables: SignInTables = SIGN_IN_TABLES
): Promise<void> {
  const { accounts } = signInTables(tables)
  await sql.run(
    `insert into ${accounts}
       (account_id, discord_id, google_id, name, avatar_url, email, created_at, updated_at)
     values (?, null, ?, ?, ?, ?, ?, ?)
     on conflict (account_id) do update set
       name = coalesce(${accounts}.name, excluded.name),
       avatar_url = coalesce(excluded.avatar_url, ${accounts}.avatar_url),
       email = coalesce(${accounts}.email, excluded.email),
       updated_at = excluded.updated_at
     where ${accounts}.google_id = excluded.google_id`,
    account.accountId,
    account.googleId,
    account.name,
    account.avatarUrl,
    account.email,
    now,
    now
  )
}

/** What detaching a sign-in came to. `last`: it is the only way the account signs in. */
export type Detached = 'detached' | 'none' | 'last'

/**
 * Takes an attached sign-in off the account, unless the account would then
 * have no way to sign in. Discord the account was born with never comes off.
 */
export async function detachSignIn(
  sql: Sql,
  column: LinkColumn,
  accountId: string,
  now: number,
  tables: SignInTables = SIGN_IN_TABLES,
  /** Which of the optional columns the site has: only those are read. */
  has: { google: boolean; password: boolean } = { google: true, password: true }
): Promise<Detached> {
  const { accounts } = signInTables(tables)
  const others = [
    "(discord_id is not null and discord_id not like 'pending:%')",
    ...(column === 'linked_discord_id' ? [] : ['linked_discord_id is not null']),
    ...(column === 'google_id' || !has.google ? [] : ['google_id is not null']),
    ...(has.password ? ['password_hash is not null'] : [])
  ].join(' or ')
  // The check and the change in one statement, so two at once cannot take off both.
  const done = await sql.first<{ account_id: string }>(
    `update ${accounts} set ${column} = null, updated_at = ?
     where account_id = ? and ${column} is not null and (${others})
     returning account_id`,
    now,
    accountId
  )
  if (done !== null) return 'detached'
  const row = await sql.first<Record<LinkColumn, string | null>>(
    `select ${column} from ${accounts} where account_id = ?`,
    accountId
  )
  return row?.[column] ? 'last' : 'none'
}
