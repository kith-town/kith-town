/**
 * Email-and-password sign-in's parts: the stored hash, the address's shape,
 * reset and verify links, rate limits, and the emails. `createAuth` puts them
 * behind its routes (`AuthConfig.password`); the tables are
 * `PASSWORD_SIGN_IN_SQL`'s.
 */

import type { Sql } from '../d1/sql'
import { base64urlJson, fromBase64urlJson, randomToken, sha256Hex } from './crypto'

const encoder = new TextEncoder()

const hex = (bytes: Uint8Array): string =>
  Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')

/** Workers cap PBKDF2 at 100 000 iterations. */
const ITERATIONS = 100_000
const SCHEME = 'pbkdf2-sha256'

/** The shortest password taken (NIST SP 800-63B's floor). */
export const PASSWORD_MIN = 8
/** The longest: past this, stretching it is a cost an attacker picks. */
export const PASSWORD_MAX = 256

async function pbkdf2(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits'
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256
  )
  return hex(new Uint8Array(bits))
}

const fromHex = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(text.match(/../g) ?? [], pair => Number.parseInt(pair, 16))

/** Two strings compared in time that depends on their length alone. */
export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** A password's stored form: `pbkdf2-sha256$<iterations>$<salt hex>$<hash hex>`, a fresh salt each time. */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return `${SCHEME}$${ITERATIONS}$${hex(salt)}$${await pbkdf2(password, salt, ITERATIONS)}`
}

/** A stored hash no password matches, checked against when there is no account, so both take as long. */
const NO_ACCOUNT = `${SCHEME}$${ITERATIONS}$${'00'.repeat(16)}$${'00'.repeat(32)}`

/** Whether the password is the one `stored` was made from. `null` (no account) costs the same and fails. */
export async function checkPassword(password: string, stored: string | null): Promise<boolean> {
  const [scheme, rounds, salt, hash] = (stored ?? NO_ACCOUNT).split('$')
  const iterations = Number(rounds)
  if (scheme !== SCHEME || !salt || !hash || !Number.isInteger(iterations) || iterations < 1)
    return false
  const made = await pbkdf2(password, fromHex(salt), Math.min(iterations, ITERATIONS))
  return sameText(made, hash) && stored !== null
}

/**
 * The address as accounts keep it (trimmed, lowercased), or `null` when it is
 * not one: a plain mailbox, nothing a mailer could read as a display name.
 */
export function normalEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const email = raw.trim().toLowerCase()
  return email.length <= 254 &&
    /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)
    ? email
    : null
}

/** Why a new password is refused, or `null` when it is taken. */
export function passwordProblem(password: unknown): string | null {
  if (typeof password !== 'string') return 'Choose a password'
  // Counted in characters, so an emoji is one.
  const length = [...password].length
  if (length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters`
  if (length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters`
  return null
}

/** What a link in an email does. */
export type LinkKind = 'reset' | 'verify' | 'add'

/** How long each link works. */
export const LINK_MS: Record<LinkKind, number> = {
  reset: 60 * 60 * 1000,
  verify: 7 * 24 * 60 * 60 * 1000,
  add: 60 * 60 * 1000
}

/**
 * A new link of this kind for the account: the token the email carries. Only
 * expired links go: one still live stays, so a stranger asking again never
 * spends the one in its owner's inbox (forgot's limits bound how many there are).
 * An `add` link carries the address it was sent to, which its hash covers: the
 * account takes that address only once the link is opened.
 */
export async function openLink(
  sql: Sql,
  accountId: string,
  kind: LinkKind,
  now: number,
  address?: string
): Promise<string> {
  const token = address === undefined ? randomToken() : `${randomToken()}.${base64urlJson(address)}`
  await sql.run(
    'delete from sign_in_tokens where account_id = ? and expires_at <= ?',
    accountId,
    now
  )
  await sql.run(
    'insert into sign_in_tokens (id, account_id, kind, expires_at) values (?, ?, ?, ?)',
    await sha256Hex(token),
    accountId,
    kind,
    now + LINK_MS[kind]
  )
  return token
}

/** The address an `add` link was sent to, or `null`. Trusted only once {@link useLink} took the link. */
export function addressIn(token: unknown): string | null {
  const [, address] = typeof token === 'string' ? token.split('.') : []
  return address === undefined ? null : normalEmail(fromBase64urlJson(address))
}

/** A link's token: 32 random bytes in hex, then the address it carries, if any. */
const LINK_TOKEN = /^[0-9a-f]{64}(?:\.[A-Za-z0-9_-]{1,1400})?$/

/**
 * The account a live link of this kind names, used up: it works once. `null`
 * for one that is unknown, of the other kind, spent or expired.
 */
export async function useLink(
  sql: Sql,
  token: unknown,
  kind: LinkKind,
  now: number,
  /** Only a link for this account; another's stays unspent. */
  accountId?: string
): Promise<string | null> {
  if (typeof token !== 'string' || !LINK_TOKEN.test(token)) return null
  // Claimed in one statement, so two requests with the same link cannot both pass.
  const row = await sql.first<{ account_id: string }>(
    `delete from sign_in_tokens where id = ? and kind = ? and expires_at > ?
       and (? is null or account_id = ?)
     returning account_id`,
    await sha256Hex(token),
    kind,
    now,
    accountId ?? null,
    accountId ?? null
  )
  return row?.account_id ?? null
}

const DAY_MS = 24 * 60 * 60 * 1000

/** One rate limit: at most `max` in each window of `windowMs`. */
export interface Limit {
  max: number
  windowMs: number
}

/**
 * Counts one attempt under `key` (kept as its SHA-256, so the table holds no
 * address in the clear); `true` when it is over the limit. A fixed
 * window: the count starts again once the window has passed.
 */
export async function overLimit(
  sql: Sql,
  key: string,
  limit: Limit,
  now: number
): Promise<boolean> {
  const id = await sha256Hex(key)
  const stale = now - limit.windowMs
  // Counts no window still needs go (an indexed delete), so the table keeps a day at most.
  await sql.run('delete from sign_in_attempts where window_start <= ?', now - DAY_MS)
  await sql.run(
    `insert into sign_in_attempts (key, window_start, count) values (?, ?, 1)
     on conflict (key) do update set
       count = case when window_start <= ? then 1 else count + 1 end,
       window_start = case when window_start <= ? then excluded.window_start else window_start end`,
    id,
    now,
    stale,
    stale
  )
  const row = await sql.first<{ count: number }>(
    'select count from sign_in_attempts where key = ?',
    id
  )
  return (row?.count ?? 0) > limit.max
}

/**
 * The limits each route counts against. Sign-in counts per caller, and per
 * caller and address together; never per address alone, so no one can lock an
 * address's owner out by guessing at it. Forgot also counts per address, as it
 * sends mail there, but past that limit it only stops mailing, still answering
 * as ever, so the owner is never told to wait because of someone else.
 * Sign-up counts per caller, whether or not the address was free: enough for a
 * whole group on one connection, too few to check a list of addresses with.
 */
export const LIMITS: Record<
  'signInCaller' | 'signIn' | 'signUp' | 'forgotCaller' | 'forgot' | 'forgotAddress' | 'link',
  Limit
> = {
  signInCaller: { max: 30, windowMs: 15 * 60 * 1000 },
  signIn: { max: 10, windowMs: 15 * 60 * 1000 },
  signUp: { max: 20, windowMs: 60 * 60 * 1000 },
  forgotCaller: { max: 10, windowMs: 60 * 60 * 1000 },
  forgot: { max: 3, windowMs: 60 * 60 * 1000 },
  forgotAddress: { max: 10, windowMs: 60 * 60 * 1000 },
  link: { max: 20, windowMs: 15 * 60 * 1000 }
}

/** An email the sign-in sends. */
export interface AuthMail {
  to: string
  subject: string
  text: string
  html: string
}

/** Sends {@link AuthMail}: a site hands in {@link cloudflareMailer}, or its own. */
export type Mailer = (mail: AuthMail) => Promise<void>

/** A Cloudflare Email Sending binding's `send`, the part used. */
export interface SendEmailBinding {
  send(message: {
    from: string | { email: string; name: string }
    to: string
    subject: string
    text: string
    html: string
  }): Promise<unknown>
}

/** A {@link Mailer} over Cloudflare Email Sending (`send_email` binding), from the site's own address. */
export function cloudflareMailer(binding: SendEmailBinding, from: string, name: string): Mailer {
  return async mail => {
    await binding.send({ from: { email: from, name }, ...mail })
  }
}

const escapeHtml = (text: string): string =>
  text.replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c
  )

/**
 * The email carrying a reset or verify link. `site` is the one the player
 * asked from; `keeper` the one that keeps the account, said once where it is
 * another, since the email comes from it.
 */
export function linkMail(
  kind: LinkKind,
  to: string,
  site: string,
  link: string,
  keeper: string = site
): AuthMail {
  const { subject, lead, ignore, button } = {
    reset: {
      subject: `Reset your ${site} password`,
      lead: `Someone asked to reset the password for your ${site} account. Open this link to choose a new one. It works once, for the next hour.`,
      ignore: 'If it wasn’t you, ignore this email: your password stays as it is.',
      button: 'Choose a new password'
    },
    verify: {
      subject: `Confirm your email for ${site}`,
      lead: `Open this link to confirm this address for your ${site} account. It works for a week.`,
      ignore: `If you didn’t make an account on ${site}, ignore this email.`,
      button: 'Confirm my email'
    },
    add: {
      subject: `Add this email to your ${site} account`,
      lead: `Someone asked to sign in to their ${site} account with this address and a password. Open this link in the browser you’re signed in with, and choose the password. It works once, for the next hour.`,
      ignore: 'If it wasn’t you, ignore this email: nothing changes.',
      button: 'Choose a password'
    }
  }[kind]
  const tail =
    keeper === site
      ? ignore
      : `${keeper} keeps the sign-in for ${site}, so this comes from there. ${ignore}`
  return {
    to,
    subject,
    text: `${lead}\n\n${link}\n\n${tail}\n`,
    html: `<p>${escapeHtml(lead)}</p><p><a href="${escapeHtml(link)}">${button}</a></p><p>${escapeHtml(tail)}</p>`
  }
}

/** The account an address signs in to, with its stored hash, or `null`. */
export async function passwordAccount(
  sql: Sql,
  accounts: string,
  email: string
): Promise<{ accountId: string; hash: string | null } | null> {
  const row = await sql.first<{ account_id: string; password_hash: string | null }>(
    `select account_id, password_hash from ${accounts} where password_email = ?`,
    email
  )
  return row === null ? null : { accountId: row.account_id, hash: row.password_hash }
}

/**
 * A new account that signs in by email and password: no Discord id until one
 * is attached, and its `email` left empty until the address is confirmed.
 */
export async function savePasswordAccount(
  sql: Sql,
  accounts: string,
  account: { accountId: string; email: string; hash: string; name: string },
  now: number
): Promise<void> {
  await sql.run(
    `insert into ${accounts}
       (account_id, discord_id, name, avatar_url, email, password_email, password_hash, created_at, updated_at)
     values (?, null, ?, null, null, ?, ?, ?, ?)`,
    account.accountId,
    account.name,
    account.email,
    account.hash,
    now,
    now
  )
}

/** The account's stored password hash, `null` when it has none. */
export async function storedHash(
  sql: Sql,
  accounts: string,
  accountId: string
): Promise<string | null> {
  const row = await sql.first<{ password_hash: string | null }>(
    `select password_hash from ${accounts} where account_id = ?`,
    accountId
  )
  return row?.password_hash ?? null
}

/** A new password for the account. */
export async function setPassword(
  sql: Sql,
  accounts: string,
  accountId: string,
  hash: string,
  now: number
): Promise<void> {
  await sql.run(
    `update ${accounts} set password_hash = ?, updated_at = ? where account_id = ?`,
    hash,
    now,
    accountId
  )
}

/**
 * An address, confirmed by its link, and a password for an account with
 * neither: `added`, `taken` where another account signs in with the address,
 * or `has-one` where this one got its own meanwhile.
 */
export async function savePasswordOn(
  sql: Sql,
  accounts: string,
  account: { accountId: string; email: string; hash: string },
  now: number
): Promise<'added' | 'taken' | 'has-one'> {
  try {
    const row = await sql.first<{ account_id: string }>(
      `update ${accounts} set password_email = ?, password_hash = ?, email_verified_at = ?,
         email = coalesce(email, ?), updated_at = ?
       where account_id = ? and password_email is null and password_hash is null
       returning account_id`,
      account.email,
      account.hash,
      now,
      account.email,
      now,
      account.accountId
    )
    return row === null ? 'has-one' : 'added'
  } catch (error) {
    // The unique index on the address refused. Anything else is real.
    if (!/unique/i.test(String(error))) throw error
    return 'taken'
  }
}

/** The account's sign-in address confirmed (a link sent to it was opened), and now its `email`. */
export async function markVerified(
  sql: Sql,
  accounts: string,
  accountId: string,
  now: number
): Promise<void> {
  await sql.run(
    `update ${accounts} set email_verified_at = coalesce(email_verified_at, ?),
       email = coalesce(email, password_email) where account_id = ?`,
    now,
    accountId
  )
}
