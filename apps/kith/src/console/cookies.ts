import { currentPerson } from '../db/users.ts'
import type { PersonId } from '../people.ts'
import type { Env } from '../env.ts'

/**
 * Kith's cookies, and the signing key's other uses (sign-in links, connect state).
 *
 * The session cookie holds a kit session's token (`src/console/session.ts`).
 *
 * `HttpOnly` so script cannot read it, `Secure` so it never crosses plaintext,
 * `SameSite=Lax` so a form on another origin cannot act as the user while still
 * letting the OAuth redirect arrive with it, and `Path=/` because the API and
 * the SPA are the same origin by design.
 */
export const SESSION_COOKIE = 'kith_session'
export const STATE_COOKIE = 'kith_oauth_state'
/** Where to land after the callback: the page "Sign in" was pressed on. */
export const NEXT_COOKIE = 'kith_next'

/** How long a sign-in link from Discord (`/console`) stays good. */
export const LOGIN_LINK_SECONDS = 10 * 60
/** Long enough to log in, short enough that a leaked link is not a key. */
const STATE_SECONDS = 10 * 60

/**
 * Everything signed with this key names what it is for, and the purpose is
 * *inside* the signed bytes.
 *
 * Without that, two things signed over the same shape of payload with the same
 * key are interchangeable — a sign-in link's token would pass for a connect
 * state, or the other way round. The prefix is what makes "this is a sign-in
 * link" a thing the signature attests to rather than a thing the reader
 * assumes.
 */
export type Purpose = 'login' | 'connect' | 'merge' | 'near'

/**
 * A sign-in link's token: for ten minutes it can sign a browser in as `userId`,
 * as many times as it is used (Discord on a phone often opens it in its own
 * browser first, and a second tap should still work). Only ever minted in reply
 * to that person's own interaction and shown only to them (an ephemeral reply),
 * and opening it only shows a page naming the account; signing in takes a press
 * there (a POST), so a link preview or a link passed to somebody else does not
 * quietly sign anybody in.
 */
export async function issueLoginToken(env: Env, userId: PersonId, now: Date): Promise<string> {
  const expiresAt = Math.floor(now.getTime() / 1000) + LOGIN_LINK_SECONDS
  const payload = `${userId}.${expiresAt}`
  return `${payload}.${await sign(env, 'login', payload)}`
}

/** The person a sign-in link names, as who they are now, if it is ours and still good. */
export async function readLoginToken(
  env: Env,
  token: string | undefined,
  now: Date
): Promise<string | undefined> {
  if (!token) return undefined
  const parts = token.split('.')
  if (parts.length !== 3) return undefined
  const [userId, expiresAt, signature] = parts as [string, string, string]
  if (!/^[\w:-]+$/.test(userId) || !/^\d+$/.test(expiresAt)) return undefined
  if (!(await verify(env, 'login', `${userId}.${expiresAt}`, signature))) return undefined
  if (Number(expiresAt) <= Math.floor(now.getTime() / 1000)) return undefined
  return currentPerson(env, userId)
}

export function stateCookie(value: string): string {
  return attributes(`${STATE_COOKIE}=${value}`, STATE_SECONDS)
}

export function nextCookie(path: string): string {
  return attributes(`${NEXT_COOKIE}=${encodeURIComponent(path)}`, STATE_SECONDS)
}

/**
 * A same-origin path, or undefined.
 *
 * The value arrives already decoded (Hono decodes the query string) and is
 * never decoded again here. Only a path is ever honoured: `//evil.example` and `/\\evil.example` are
 * read by browsers as another host, so anything that is not a single leading
 * slash followed by something other than a slash or backslash is refused, and
 * the landing falls back to the default.
 */
export function safeNext(path: string | undefined | null): string | undefined {
  if (!path) return undefined
  if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) return undefined
  // Control characters, and anything a Location header cannot carry as-is.
  // Printable ASCII only: that leaves out the control characters too.
  if (/[^\u0020-\u007e]/.test(path)) return undefined
  return path
}

/** The cookie holds the path URI-encoded; a value that will not decode is no path. */
export function nextFromCookie(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  try {
    return safeNext(decodeURIComponent(raw))
  } catch {
    return undefined
  }
}

/** Same attributes, zero age: the only way a Set-Cookie removes one. */
export function clear(name: string): string {
  return attributes(`${name}=`, 0)
}

function attributes(pair: string, maxAge: number): string {
  return `${pair}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=') || undefined
  }
  return undefined
}

/** 128 bits. Used for the OAuth `state`, which exists only to be unguessable. */
export function mintState(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('')
}

async function key(env: Env): Promise<CryptoKey> {
  if (!env.CONSOLE_SESSION_SECRET) throw new Error('CONSOLE_SESSION_SECRET is not set')
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.CONSOLE_SESSION_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  )
}

export async function sign(env: Env, purpose: Purpose, payload: string): Promise<string> {
  const mac = await crypto.subtle.sign(
    'HMAC',
    await key(env),
    new TextEncoder().encode(`${purpose}:${payload}`)
  )
  return Array.from(new Uint8Array(mac), byte => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * `crypto.subtle.verify` rather than comparing strings: a `===` on a MAC leaks
 * how many leading bytes were right, one request at a time.
 */
export async function verify(
  env: Env,
  purpose: Purpose,
  payload: string,
  signature: string
): Promise<boolean> {
  const bytes = signature.match(/../g)
  if (!bytes || bytes.length !== 32) return false

  return crypto.subtle.verify(
    'HMAC',
    await key(env),
    Uint8Array.from(bytes, byte => Number.parseInt(byte, 16)),
    new TextEncoder().encode(`${purpose}:${payload}`)
  )
}
