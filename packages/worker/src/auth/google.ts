// Google sign-in, and taking a Google or Discord off an account (`detach`).
import {
  decodeIdToken,
  Google,
  generateCodeVerifier,
  generateState,
  OAuth2RequestError
} from 'arctic'
import { json, readCookie, redirect, setCookie, sitePath } from '../http'
import { reportError } from '../errors/server'
import { base64urlJson, fromBase64urlJson, sha256Hex } from './crypto'
import type { LinkColumn } from './store'
import {
  accountById,
  detachSignIn,
  googleAccountIdOf,
  saveGoogleAccount,
  readSession,
  SESSION_MS
} from './store'
import {
  attachTo,
  backHere,
  failed,
  freshSet,
  isFresh,
  linked,
  openWhileHeld,
  unfinished
} from './core'
import { bodyOf } from './password-routes'
import { dropPasses } from './hand-off'
import { AUTH_PATHS, GOOGLE_ISSUERS, audienceIs } from './auth-config'
import { OAUTH_TTL_S, type OAuthCookie, httpsUrl, inTime, isGooglePicture } from './auth-shared'
import type { AuthCtx } from './context'

export const googleClient = (c: AuthCtx, url: URL): Google | null =>
  c.config.google
    ? new Google(
        c.config.google.clientId,
        c.config.google.clientSecret,
        `${url.origin}${c.paths.googleCallback ?? AUTH_PATHS.googleCallback}`
      )
    : null

/** `GET google/sign-in?to=&link=`: to Google, PKCE and state in a cookie. */
export function googleSignIn(c: AuthCtx, url: URL): Response {
  const google = googleClient(c, url)
  if (google === null) return new Response('Sign-in is not configured here', { status: 503 })
  const state = generateState()
  const verifier = generateCodeVerifier()
  const to = sitePath(url.searchParams.get('to'), c.frontDoor)
  const link = url.searchParams.get('link') === '1'
  const authorize = google.createAuthorizationURL(state, verifier, ['openid', 'email', 'profile'])
  // Always the chooser: a shared computer must not sign in as whoever used it last.
  authorize.searchParams.set('prompt', 'select_account')
  return redirect(authorize.href, [
    setCookie(
      url,
      c.googleCookie,
      base64urlJson({ state, verifier, to, ...(link ? { link } : {}) }),
      OAUTH_TTL_S,
      { path: c.googlePath }
    )
  ])
}

/** Google's ID token claims read. */
export interface GoogleClaims {
  iss?: unknown
  aud?: unknown
  azp?: unknown
  sub?: unknown
  email?: unknown
  email_verified?: unknown
  name?: unknown
  picture?: unknown
}

/**
 * `GET google/callback`: the code traded for an ID token, straight from
 * Google's token endpoint over TLS (so its claims are Google's, OpenID
 * Connect §3.1.3.7), then the account signed in to (made the first time),
 * or with `link`, attached to the signed-in one. Never joined by email.
 */
export async function googleCallback(c: AuthCtx, request: Request, url: URL): Promise<Response> {
  const raw = readCookie(request, c.googleCookie)
  const value = raw ? (fromBase64urlJson(raw) as Partial<OAuthCookie> | null) : null
  const clear = setCookie(url, c.googleCookie, '', 0, { path: c.googlePath })
  const to = sitePath(typeof value?.to === 'string' ? value.to : null, c.frontDoor)
  const link = value?.link === true
  const fail = (): Response =>
    redirect(unfinished(c, url, to), [
      clear,
      ...(link ? [linked(c, url, 'failed')] : failed(c, url, true))
    ])
  const code = url.searchParams.get('code')
  const google = googleClient(c, url)
  if (
    !code ||
    !google ||
    typeof value?.state !== 'string' ||
    typeof value.verifier !== 'string' ||
    value.state !== url.searchParams.get('state')
  )
    return fail()
  try {
    const tokens = await inTime(google.validateAuthorizationCode(code, value.verifier), 'Google')
    const claims = decodeIdToken(tokens.idToken()) as GoogleClaims
    // Unsigned is allowed over TLS from the token endpoint; a wrong issuer or audience never is.
    if (
      !GOOGLE_ISSUERS.includes(String(claims.iss)) ||
      !audienceIs(claims.aud, claims.azp, c.config.google?.clientId ?? '')
    )
      throw new Error('Google gave a token for someone else')
    if (typeof claims.sub !== 'string' || claims.sub === '')
      throw new Error('Google gave no subject')
    const googleId = claims.sub
    const email =
      claims.email_verified === true && typeof claims.email === 'string'
        ? claims.email.toLowerCase()
        : null
    if (link) {
      const outcome = await attachTo(c, request, 'google_id', googleId)
      // An account with no address yet takes the one Google confirmed.
      if (outcome === 'attached' && email !== null)
        await c.config.sql
          .run(
            `update ${c.tables.accounts} set email = coalesce(email, ?) where google_id = ?`,
            email,
            googleId
          )
          .catch(err => reportError(err, { step: 'attach-google-email' }))
      return redirect(to, [clear, linked(c, url, outcome)])
    }
    const at = c.now()
    const known = await googleAccountIdOf(c.config.sql, googleId, c.tables)
    const save = (accountId: string) =>
      saveGoogleAccount(
        c.config.sql,
        {
          accountId,
          googleId,
          name: typeof claims.name === 'string' && claims.name ? claims.name.slice(0, 64) : null,
          avatarUrl: httpsUrl(claims.picture),
          email
        },
        at,
        c.tables
      )
    // Attached to an account born another way: its profile is that way's,
    // untouched. Only an account whose picture is Google's (or none) follows it.
    const own = known === null ? null : await accountById(c.config.sql, known, c.tables)
    const attached =
      own !== null &&
      (own.discordId !== null ||
        Boolean(own.testEmail) ||
        // A Google account keeps following Google's picture once it adds an email and password.
        (own.avatarUrl === null ? Boolean(own.passwordEmail) : !isGooglePicture(own.avatarUrl)))
    let accountId = known ?? crypto.randomUUID()
    try {
      if (!attached) await save(accountId)
    } catch (error) {
      // A first sign-in racing another (two tabs): the other made the account.
      const made = known === null ? await googleAccountIdOf(c.config.sql, googleId, c.tables) : null
      if (made === null) throw error
      accountId = made
    }
    const owner = accountId
    const token = await openWhileHeld(c, request, owner, at, async () => {
      return (await googleAccountIdOf(c.config.sql, googleId, c.tables)) === owner
    })
    return redirect(to, [
      clear,
      setCookie(url, c.sessionCookie, token, SESSION_MS / 1000),
      ...backHere(c, request, url),
      ...(await freshSet(c, url, accountId)),
      ...failed(c, url, false)
    ])
  } catch (err) {
    const reason =
      err instanceof OAuth2RequestError ? `: ${err.code} ${err.description ?? ''}`.trimEnd() : ''
    reportError(err, { step: 'google-sign-in', message: `Google sign-in failed${reason}` })
    return fail()
  }
}

/**
 * `POST detach {method: 'discord' | 'google'}`, signed in within the last
 * few minutes: an attached sign-in taken off, unless it is the account's
 * only way in (409). Discord the account was born with never comes off.
 */
export async function detach(c: AuthCtx, request: Request): Promise<Response> {
  const raw = readCookie(request, c.sessionCookie)
  const found = raw ? await readSession(c.config.sql, raw, c.now(), false, c.tables) : null
  if (found === null) return json({ errorMessage: 'Not signed in' }, 401)
  if (!(await isFresh(c, request, found.account.accountId)))
    return json({ errorMessage: 'Sign in again to change how you sign in' }, 403)
  const method = (await bodyOf(c, request)).method
  const column: LinkColumn | null =
    method === 'discord'
      ? 'linked_discord_id'
      : method === 'google' && c.config.google
        ? 'google_id'
        : null
  if (column === null) return json({ errorMessage: 'Nothing to take off' }, 400)
  const outcome = await detachSignIn(
    c.config.sql,
    column,
    found.account.accountId,
    c.now(),
    c.tables,
    {
      google: c.config.google !== undefined,
      password: c.config.password !== undefined
    }
  )
  if (outcome === 'last')
    return json({ errorMessage: 'This is the only way you sign in. Add another first.' }, 409)
  if (outcome === 'none') return json({ errorMessage: 'Nothing to take off' }, 404)
  // Whoever signed in through it is signed out: only this browser stays.
  await c.config.sql.run(
    `delete from ${c.tables.sessions} where account_id = ? and id != ?`,
    found.account.accountId,
    await sha256Hex(raw ?? '')
  )
  await dropPasses(c, found.account.accountId)
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
}
