// A sibling's sign-in pages relayed to the trusted site (`HandOffConfig.relay`).
import { generateCodeVerifier } from 'arctic'
import { json, sitePath } from '../http'
import { reportError } from '../errors/server'
import { sha256Hex } from './crypto'
import { discordClient, missingColumn, openFresh } from './core'
import { accountById, accountIdOf, linkedAccountIdOf } from './store'
import {
  type Relayed,
  bodyOf,
  forgotPassword,
  passwordSignIn,
  resetPassword,
  signUp,
  signedInAs
} from './password-routes'
import { passable, profileFor, tiedAccount } from './hand-off'
import {
  AUTH_PATHS,
  Auth,
  RELAY_CALLER_HEADER,
  type RelayRoute,
  type WaitUntil
} from './auth-config'
import {
  ATTACHED_PATH,
  SNOWFLAKE,
  TOKEN,
  inTime,
  relayRouteOf,
  siblingAt,
  withSlash
} from './auth-shared'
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
    const asked = handOff.relay.fetch(
      new Request(`https://${from}.relay${AUTH_PATHS.relay ?? '/auth/relay/'}${route}/`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [RELAY_CALLER_HEADER]: request.headers.get('cf-connecting-ip') ?? 'unknown'
        },
        body: JSON.stringify(forwarded)
      })
    )
    // Read whole inside the limit, so a body that stalls after its headers fails too.
    res = await inTime(
      asked.then(async answer => {
        const read = await answer.arrayBuffer()
        return new Response(read.byteLength === 0 ? null : read, answer)
      }),
      from
    )
  } catch (err) {
    reportError(err, { step: 'relay', message: `Sign-in relay to ${from} failed` })
    // The new password may be set all the same: the answer is what was lost.
    if (route === 'reset')
      return json(
        {
          errorMessage:
            'Something went wrong. Try signing in with your new password first. If it doesn’t work, set it again here. If this link no longer works, ask for a new one.'
        },
        502
      )
    if (route === 'sign-up')
      return json(
        {
          errorMessage:
            'Something went wrong, but your account may be made. Check your email for a link to confirm your address. If none comes, try again.'
        },
        502
      )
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
    // Before the pass is spent, as a hand-off's (`arrive`).
    const at = c.now()
    const profile = await profileFor(c, sibling, from, code, verifier)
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
    // The password is changed and the link spent, so trying again could only fail.
    if (route === 'reset')
      return json({ message: 'Your password is changed. Sign in with it.' }, 202)
    return json({ errorMessage: 'Sign-in isn’t working right now. Try again soon.' }, 502)
  }
}

/**
 * `POST attached {discordId}`, from a sibling's Worker alone (never relayed
 * for a browser): the account here that Discord is attached to, `{account}`,
 * or null for one attached to none or with an account of its own.
 */
async function attachedFor(c: AuthCtx, request: Request, site: string): Promise<Response> {
  if (siblingAt(c.config.handOff, site, new URL(request.url)) === null || c.config.handOff?.trusts)
    return json({ errorMessage: 'Not a site this one signs in' }, 404)
  const { discordId } = await bodyOf(c, request)
  if (typeof discordId !== 'string' || !SNOWFLAKE.test(discordId))
    return json({ errorMessage: 'discordId' }, 400)
  const { sql } = c.config
  const linked =
    (await accountIdOf(sql, discordId, undefined, c.tables)) === null
      ? await linkedAccountIdOf(sql, discordId, c.tables).catch(missingColumn)
      : null
  const account = linked === null ? null : await accountById(sql, linked, c.tables)
  return json({ account: account !== null && passable(c, account) ? account.accountId : null })
}

/** {@link Auth.relay}: a sibling's sign-in, relayed here by its Worker. */
export async function relayFor(
  c: AuthCtx,
  request: Request,
  ask: { site: string; ctx?: WaitUntil | undefined }
): Promise<Response> {
  const url = new URL(request.url)
  if (request.method === 'POST' && withSlash(url.pathname) === ATTACHED_PATH)
    return attachedFor(c, request, ask.site)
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
  const work = answerRelayed(c, route, own, there, relayed, ask.ctx)
  // Seen through even if the sibling stops waiting: cut off part way, a reset
  // would have spent its link for nothing, as would a sign-in that confirms an address, and a
  // sign-up left an account nobody can confirm.
  if (route !== 'forgot') ask.ctx?.waitUntil(work)
  return work
}

/** The relayed route's own answer. */
function answerRelayed(
  c: AuthCtx,
  route: RelayRoute,
  own: Request,
  there: URL,
  relayed: Relayed,
  ctx: WaitUntil | undefined
): Promise<Response> {
  switch (route) {
    case 'sign-in':
      return passwordSignIn(c, own, there, relayed)
    case 'sign-up':
      return signUp(c, own, there, ctx, relayed)
    case 'forgot':
      return forgotPassword(c, own, there, ctx, relayed)
    case 'reset':
      return resetPassword(c, own, there, ctx, relayed)
  }
}
