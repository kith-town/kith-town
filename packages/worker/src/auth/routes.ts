// The session routes: Discord's callback, session, sign-out, delete and export, the Activity, test sign-in.
import { OAuth2RequestError } from 'arctic'
import { json, readCookie, redirect, setCookie, sitePath } from '../http'
import { reportError } from '../errors/server'
import { passwordHash, sha256Hex } from './crypto'
import { sameText } from './password'
import {
  closeSession,
  forgetAccount,
  readSession,
  SESSION_MS,
  saveTestAccount,
  testAccountIdOf,
  testSecret
} from './store'
import {
  attachTo,
  backHere,
  discordClient,
  failed,
  freshSet,
  handOn,
  identityFor,
  linked,
  openFresh,
  personOf,
  readOAuth,
  realDiscord,
  sessionSet,
  signInAs,
  unfinished
} from './core'
import type { AccountExport, SessionAnswer } from './auth-config'
import { type DiscordUser, SIGN_IN_TIMEOUT_MS, activityCookie, inTime } from './auth-shared'
import type { AuthCtx } from './context'

export async function callback(c: AuthCtx, request: Request, url: URL): Promise<Response> {
  const handed = handOn(c, url)
  if (handed !== null) return handed
  const saved = readOAuth(c, request)
  const clear = setCookie(url, c.oauthCookie, '', 0, { path: c.oauthPath })
  const to = sitePath(saved?.to, c.frontDoor)
  const code = url.searchParams.get('code')
  const discord = discordClient(c, url)
  // Cancelled on Discord's page, or a stale or forged round trip.
  if (!code || saved === null || saved.state !== url.searchParams.get('state') || !discord)
    return redirect(unfinished(c, url, to), [
      clear,
      ...(saved?.link ? [linked(c, url, 'failed')] : failed(c, url, true))
    ])
  try {
    const tokens = await inTime(discord.validateAuthorizationCode(code, saved.verifier), 'Discord')
    const res = await fetch('https://discord.com/api/v10/users/@me', {
      headers: { authorization: `Bearer ${tokens.accessToken()}` },
      signal: AbortSignal.timeout(SIGN_IN_TIMEOUT_MS)
    })
    if (!res.ok) throw new Error(`Discord /users/@me answered ${res.status}`)
    const user = (await res.json()) as DiscordUser
    if (saved.link)
      return redirect(to, [
        clear,
        linked(c, url, await attachTo(c, request, 'linked_discord_id', user.id, user.username))
      ])
    const { token, accountId } = await signInAs(
      c,
      request,
      user,
      !(c.config.scopes ?? ['identify', 'email']).includes('email')
    )
    return redirect(to, [
      clear,
      setCookie(url, c.sessionCookie, token, SESSION_MS / 1000),
      ...backHere(c, request, url),
      ...(await freshSet(c, url, accountId)),
      ...failed(c, url, false)
    ])
  } catch (err) {
    // Discord's refusal is named (`invalid_client` is a wrong secret), not just its stack.
    const reason =
      err instanceof OAuth2RequestError ? `: ${err.code} ${err.description ?? ''}`.trimEnd() : ''
    reportError(err, { step: 'discord-sign-in', message: `Discord sign-in failed${reason}` })
    return redirect(unfinished(c, url, to), [
      clear,
      ...(saved.link ? [linked(c, url, 'failed')] : failed(c, url, true))
    ])
  }
}

export async function session(c: AuthCtx, request: Request, url: URL): Promise<Response> {
  const raw = readCookie(request, c.sessionCookie)
  const signedOut = () => json(null, 401, raw ? [sessionSet(c, request, url, '', 0)] : [])
  if (!raw) return signedOut()
  const found = await readSession(c.config.sql, raw, c.now(), true, c.tables)
  if (found === null) return signedOut()
  const answer: SessionAnswer = {
    account: found.account.accountId,
    person: await personOf(c, found.account),
    name: found.account.name,
    avatarUrl: found.account.avatarUrl,
    ...(found.account.passwordEmail
      ? {
          email: found.account.passwordEmail,
          emailVerified: found.account.emailVerifiedAt != null
        }
      : {}),
    methods: {
      discord: realDiscord(c, found.account) !== null,
      ...(c.config.google ? { google: Boolean(found.account.googleId) } : {}),
      ...(c.config.password ? { password: found.account.hasPassword === true } : {})
    }
  }
  return json(
    answer,
    200,
    found.renewed ? [sessionSet(c, request, url, raw, SESSION_MS / 1000)] : []
  )
}

export const closed = (c: AuthCtx, request: Request, url: URL): Response => {
  const headers = new Headers({ 'cache-control': 'no-store' })
  headers.append('set-cookie', sessionSet(c, request, url, '', 0))
  if (readCookie(request, c.freshCookie))
    headers.append('set-cookie', setCookie(url, c.freshCookie, '', 0))
  // A session there renews as it is used, and would sign them straight back in: until
  // they sign in here again, or the 400 days browsers keep a cookie.
  if (c.config.handOff?.trusts !== undefined)
    headers.append('set-cookie', setCookie(url, c.leftCookie, '1', 400 * 24 * 60 * 60))
  return new Response(null, { status: 204, headers })
}

export async function signOut(c: AuthCtx, request: Request, url: URL): Promise<Response> {
  const raw = readCookie(request, c.sessionCookie)
  if (raw) await closeSession(c.config.sql, raw, c.tables)
  // A recent sign-in no longer counts once this browser signs out.
  const fresh = readCookie(request, c.freshCookie)
  if (fresh)
    await c.config.sql
      .run("delete from sign_in_tokens where id = ? and kind = 'fresh'", await sha256Hex(fresh))
      .catch(err => reportError(err, { step: 'sign-out-fresh' }))
  return closed(c, request, url)
}

/** Everything the account holds, then its sign-in and every session, so no cookie outlives it. */
export async function deleteAccount(c: AuthCtx, request: Request, url: URL): Promise<Response> {
  const raw = readCookie(request, c.sessionCookie)
  const found = raw ? await readSession(c.config.sql, raw, c.now(), true, c.tables) : null
  if (found === null)
    return json(
      { errorMessage: 'Not signed in' },
      401,
      raw ? [sessionSet(c, request, url, '', 0)] : []
    )
  const refused = (await c.config.removeAccount?.(await identityFor(c, found.account))) ?? null
  if (refused !== null) return refused
  await forgetAccount(c.config.sql, found.account.accountId, c.tables)
  return closed(c, request, url)
}

/**
 * `GET export-account`: the account's file ({@link AccountExport}), as a
 * download. Read only, so a plain link starts it; the answer is never cached,
 * and another site's script cannot read it.
 */
export async function exportAccount(c: AuthCtx, request: Request): Promise<Response> {
  const raw = readCookie(request, c.sessionCookie)
  const found = raw ? await readSession(c.config.sql, raw, c.now(), false, c.tables) : null
  if (found === null) return json({ errorMessage: 'Not signed in' }, 401)
  const { account } = found
  const data = (await c.config.exportAccount?.(await identityFor(c, account))) ?? {}
  if (data instanceof Response) return data
  const at = new Date(c.now())
  const file: AccountExport = {
    site: c.config.cookiePrefix,
    exportedAt: at.toISOString(),
    account: {
      accountId: account.accountId,
      discordId: account.discordId,
      name: account.name,
      avatarUrl: account.avatarUrl,
      email: account.email ?? account.passwordEmail ?? account.testEmail ?? null
    },
    data
  }
  const day = file.exportedAt.slice(0, 10)
  return new Response(JSON.stringify(file, null, 2), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="${c.config.cookiePrefix}-account-${day}.json"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    }
  })
}

/** `GET activity`: the client id the Activity's SDK starts with, or 503 unset. */
export function activityClient(c: AuthCtx): Response {
  if (!c.config.discord) return new Response('Sign-in is not configured here', { status: 503 })
  return json({ clientId: c.config.discord.clientId })
}

/**
 * `POST activity {code}`: the code the SDK's `authorize` gave, traded with
 * Discord (an Activity's code has no redirect), the account saved and a
 * session opened in the frame's partitioned cookie. Answers Discord's access
 * token, which the SDK's `authenticate` takes. A refused code is a 401, and
 * nothing is saved.
 */
export async function activityToken(c: AuthCtx, request: Request): Promise<Response> {
  if (!c.config.discord) return new Response('Sign-in is not configured here', { status: 503 })
  const body = (await request.json().catch(() => null)) as { code?: unknown } | null
  const code = body?.code
  if (typeof code !== 'string' || code === '') return json({ errorMessage: 'No code' }, 400)
  const refused = (): Response => json({ errorMessage: 'Discord refused the sign-in' }, 401)
  const { clientId, clientSecret } = c.config.discord
  let accessToken: string
  let user: DiscordUser
  try {
    const traded = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'authorization_code',
        code
      }),
      signal: AbortSignal.timeout(SIGN_IN_TIMEOUT_MS)
    })
    if (!traded.ok) throw new Error(`Discord refused the Activity's code: ${traded.status}`)
    const given = ((await traded.json()) as { access_token?: unknown }).access_token
    if (typeof given !== 'string' || given === '')
      throw new Error('Discord gave the Activity no access token')
    accessToken = given
    const res = await fetch('https://discord.com/api/v10/users/@me', {
      headers: { authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(SIGN_IN_TIMEOUT_MS)
    })
    if (!res.ok) throw new Error(`Discord /users/@me answered ${res.status}`)
    user = (await res.json()) as DiscordUser
  } catch (err) {
    reportError(err, { step: 'activity-sign-in' })
    return refused()
  }
  let token: string
  try {
    // The Activity asks `identify` only: a saved email stays.
    token = (await signInAs(c, request, user, true)).token
  } catch (err) {
    reportError(err, { step: 'activity-sign-in', message: 'Activity sign-in could not be saved' })
    return json({ errorMessage: 'Sign-in failed' }, 500)
  }
  return json({ accessToken }, 200, [activityCookie(c.sessionCookie, token, SESSION_MS / 1000)])
}

/**
 * The test seam: `signUp` makes the account (and refuses one that exists, so
 * a run never inherits another's data); `signIn` returns to one with the same
 * password.
 */
export async function testSignIn(c: AuthCtx, request: Request, url: URL): Promise<Response> {
  const body = (await request.json().catch(() => null)) as {
    email?: unknown
    password?: unknown
    flow?: unknown
  } | null
  const { email, password, flow } = body ?? {}
  if (typeof email !== 'string' || typeof password !== 'string' || email === '')
    return new Response('email and password', { status: 400 })
  const secret = await passwordHash(password, email)
  const existing = await testSecret(c.config.sql, email, c.tables)
  const matches = typeof existing === 'string' && sameText(existing, secret)
  if (flow === 'signIn' ? !matches : existing !== undefined)
    return new Response(flow === 'signIn' ? 'Invalid credentials' : 'Account exists', {
      status: flow === 'signIn' ? 401 : 409
    })
  const at = c.now()
  const accountId = (await testAccountIdOf(c.config.sql, email, c.tables)) ?? crypto.randomUUID()
  try {
    await saveTestAccount(c.config.sql, { accountId, email, secret }, at, c.tables)
  } catch (error) {
    // Two sign-ups for one email at once: the other made it.
    const made =
      flow !== 'signIn' &&
      (await testSecret(c.config.sql, email, c.tables).catch(() => undefined)) !== undefined
    if (made) return new Response('Account exists', { status: 409 })
    throw error
  }
  const token = await openFresh(c, request, accountId, at)
  return new Response(null, {
    status: 204,
    headers: [
      ['set-cookie', sessionSet(c, request, url, token, SESSION_MS / 1000)],
      ...[...backHere(c, request, url), ...(await freshSet(c, url, accountId))].map(
        c => ['set-cookie', c] as [string, string]
      )
    ]
  })
}
