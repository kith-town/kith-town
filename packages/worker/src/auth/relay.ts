// A sibling's sign-in pages relayed to the trusted site (`HandOffConfig.relay`).
import { generateCodeVerifier } from 'arctic'
import { json, sitePath } from '../http'
import { reportError } from '../errors/server'
import { sha256Hex } from './crypto'
import { discordClient, openFresh } from './core'
import {
  type Relayed,
  bodyOf,
  forgotPassword,
  passwordSignIn,
  resetPassword,
  signUp,
  signedInAs
} from './password-routes'
import { profileFor, tiedAccount } from './hand-off'
import {
  AUTH_PATHS,
  Auth,
  RELAY_CALLER_HEADER,
  type RelayRoute,
  type WaitUntil
} from './auth-config'
import { TOKEN, relayRouteOf, siblingAt } from './auth-shared'
import type { AuthCtx } from './context'

/**
 * `POST <paths.relay><route>/` on a site that takes hand-offs: its own sign-in
 * page's email routes, relayed to the trusted site (`HandOffConfig.relay`).
 * A pass comes back for a sign-in or a reset, redeemed here as a hand-off's
 * is, and the visitor is signed in here; anything else is passed on as it came.
 */
export async function relayHere(
  c: AuthCtx,
  request: Request,
  url: URL,
  route: RelayRoute
): Promise<Response> {
  const handOff = c.config.handOff
  const from = handOff?.trusts
  const sibling = siblingAt(handOff, from ?? null, url)
  if (handOff?.relay === undefined || from === undefined || sibling === null)
    return new Response('Not Found', { status: 404 })
  const body = await bodyOf(c, request)
  const verifier = generateCodeVerifier()
  const forwarded: Record<string, unknown> = { challenge: await sha256Hex(verifier) }
  for (const key of ['email', 'password', 'name', 'token', 'confirm'])
    if (typeof body[key] === 'string') forwarded[key] = body[key]
  // Kept on the emailed link, so confirming or resetting still ends where they were going.
  if ((route === 'sign-up' || route === 'forgot') && typeof body.to === 'string')
    forwarded.to = body.to
  let res: Response
  try {
    res = await handOff.relay.fetch(
      new Request(`https://${from}.relay${AUTH_PATHS.relay ?? '/auth/relay/'}${route}/`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [RELAY_CALLER_HEADER]: request.headers.get('cf-connecting-ip') ?? 'unknown'
        },
        body: JSON.stringify(forwarded)
      })
    )
  } catch (err) {
    reportError(err, { step: 'relay', message: `Sign-in relay to ${from} failed` })
    return json({ errorMessage: 'Sign-in isn’t working right now. Try again soon.' }, 502)
  }
  if (!(route === 'sign-in' || route === 'reset') || !res.ok) {
    const headers: Record<string, string> = { 'cache-control': 'no-store' }
    for (const name of ['content-type', 'retry-after']) {
      const value = res.headers.get(name)
      if (value !== null) headers[name] = value
    }
    return new Response(res.status === 204 ? null : await res.text(), {
      status: res.status,
      headers
    })
  }
  try {
    const answer = (await res.json()) as { code?: unknown } | null
    const code = answer?.code
    if (typeof code !== 'string' || !TOKEN.test(code))
      throw new Error(`${from}'s relay gave no pass`)
    const profile = await profileFor(c, sibling, from, code, verifier)
    const at = c.now()
    const accountId = await tiedAccount(c, `${from}:${profile.account}`, profile, at)
    // An account made ahead here waits for its owner's Discord username.
    if (accountId === 'discord' && discordClient(c, url) === null)
      return json({ errorMessage: 'This account signs in here with Discord.' }, 409)
    if (accountId === 'discord')
      return json({
        to: `${c.paths.signIn}?${new URLSearchParams({ to: sitePath(typeof body.to === 'string' ? body.to : null, c.frontDoor) })}`
      })
    return signedInAs(
      c,
      request,
      url,
      accountId,
      await openFresh(c, request, accountId, at),
      body.to
    )
  } catch (err) {
    reportError(err, { step: 'relay', message: 'Relayed sign-in could not be finished' })
    return json({ errorMessage: 'Sign-in isn’t working right now. Try again soon.' }, 502)
  }
}

/** {@link Auth.relay}: a sibling's sign-in, relayed here by its Worker. */
export async function relayFor(
  c: AuthCtx,
  request: Request,
  ask: { site: string; ctx?: WaitUntil | undefined }
): Promise<Response> {
  const url = new URL(request.url)
  const route = relayRouteOf(url.pathname)
  const home = siblingAt(c.config.handOff, ask.site, url)
  if (request.method !== 'POST')
    return new Response('Method Not Allowed', { status: 405, headers: { allow: 'POST' } })
  if (
    route === null ||
    home === null ||
    !c.config.password ||
    c.config.handOff?.trusts !== undefined
  )
    return json({ errorMessage: 'Not a sign-in this site relays' }, 404)
  const body = await bodyOf(c, request)
  const challenge = typeof body.challenge === 'string' ? body.challenge : ''
  if ((route === 'sign-in' || route === 'reset') && !TOKEN.test(challenge))
    return json({ errorMessage: 'challenge' }, 400)
  const relayed: Relayed = {
    site: ask.site,
    challenge,
    pages: {
      signIn: c.config.handOff?.relayPages?.signIn ?? '/sign-in/',
      reset: c.config.handOff?.relayPages?.reset ?? '/reset-password/'
    }
  }
  // As the visitor's own request, from the sibling's address: its emails
  // link to the sibling's pages, its limits count the visitor's address.
  const there = new URL(sitePath(url.pathname, '/'), home.origin)
  const caller = request.headers.get(RELAY_CALLER_HEADER) ?? 'unknown'
  const own = new Request(there, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': caller.slice(0, 64) },
    body: JSON.stringify(body)
  })
  switch (route) {
    case 'sign-in':
      return passwordSignIn(c, own, there, relayed)
    case 'sign-up':
      return signUp(c, own, there, relayed)
    case 'forgot':
      return forgotPassword(c, own, there, ask.ctx, relayed)
    case 'reset':
      return resetPassword(c, own, there, relayed)
  }
}
