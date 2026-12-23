/**
 * Discord sign-in for a site's Worker: OAuth with PKCE (arctic), accounts and
 * sessions in D1 (`./store.ts`), the session in an HttpOnly cookie. Both SRD
 * sites ran their own copy of this; `createAuth` is that copy, configured.
 *
 *   - `GET  sign-in?to=`  → Discord; `to` is a path on this site, so the
 *     player comes back to the page they left.
 *   - `GET  callback`     → the account saved, a session opened, back to `to`.
 *     A round trip that did not finish lands there signed out, with the
 *     `failedMark` cookie (when configured) so the page can say so.
 *   - `GET  session`      → who is signed in ({@link SessionAnswer}), or 401.
 *   - `POST sign-out`     → the session closed.
 *   - `POST delete-account` → `removeAccount`, then the sign-in and every session.
 *   - `GET  export-account` → everything the account holds, as one JSON file
 *     ({@link AccountExport}): its sign-in, less any credential, and what
 *     `exportAccount` answers for the site. Served only where the site sets
 *     `exportAccount`, so no file claims to be whole that is not.
 *
 * Opt-ins a site turns on in {@link AuthConfig}:
 *
 *   - `activity`: a Discord Activity's frame signs in through `GET activity`
 *     (the client id) and `POST activity {code}` (the Embedded App SDK's code
 *     traded for a session and Discord's access token). Discord shows the frame
 *     on discord.com, so its cookies are partitioned (CHIPS), and its POSTs
 *     count as the site's own.
 *   - `callbackOrigin` with `previewSuffix`: a preview build's round trip comes
 *     back through the one callback Discord lists, which hands the code on to
 *     the preview named in the state. The state is the browser's to write, so
 *     only a host the site alone can serve is ever handed a code: one DNS label
 *     followed by the site's own preview suffix.
 *   - `testSignIn`: `POST test-sign-in {email, password, flow}`, accounts with
 *     no Discord, for end-to-end tests. Never on in production.
 *   - `handOff`: signed in on one family site, signed in on its siblings, by a
 *     link through `hand-off` (below). Each site keeps its own accounts and
 *     sessions; each account is tied to the one it was first handed on from.
 *
 * The hand-off is OAuth's code flow with PKCE between two sites, each its own
 * Worker, with no secret shared. A link from site A to site B goes to B's
 * `GET hand-off?from=a&to=/path`:
 *
 *   1. B, signed out, keeps a state and a PKCE verifier in a short cookie and
 *      sends the browser to A's `GET hand-off?for=b&state&challenge`.
 *   2. A, signed in with Discord, keeps a one-minute pass bound to `b` and the
 *      challenge, and sends the browser back to B's `hand-off?from=a&state&code`
 *      (signed out: `none=1` for the code). A sends a pass only to a sibling it lists.
 *      Where B's link was its "Sign in with A" button (`sign-in=1`), a visitor
 *      signed out on A signs in there first, on `handOff.signInPage`, which
 *      wears B's brand, and the hand-off resumes from there.
 *   3. B checks the state against its cookie, then redeems the code with A
 *      from its Worker: `POST hand-off {code, verifier, for}` answers the
 *      account's Discord id, name and avatar, and spends the pass.
 *   4. B signs in the account tied to A's (`central_id`, `HAND_OFF_TIE_SQL`):
 *      on a first visit, the account A's Discord id already signs in to here,
 *      tied now, or a new one. It lands on `to`; anything that fails lands
 *      there signed out.
 *
 * A code is spent once, within a minute, and only with the verifier B keeps in
 * its HttpOnly cookie. The state cookie means a browser only ever lands signed
 * in to a hand-off it started; a code that comes back to a browser that did not
 * start it (someone else's link) is spent at once, so it redeems nothing later.
 *
 *
 * The parts, each taking the site's {@link AuthCtx} (`./context.ts`) first:
 * `./core.ts` (sessions, Discord's round trip, attaching), `./routes.ts` (the
 * session routes, the Activity, test sign-in), `./password-routes.ts`,
 * `./hand-off.ts`, `./relay.ts` and `./google.ts`. Types and paths are in
 * `./auth-config.ts`; the constants and pure helpers in `./auth-shared.ts`.
 */

import { readCookie, sameOrigin } from '../http'
import { readSession } from './store'
import { fromPage, fromSite, identityFor, signIn } from './core'
import {
  activityClient,
  activityToken,
  callback,
  deleteAccount,
  exportAccount,
  session,
  signOut,
  testSignIn
} from './routes'
import {
  changePassword,
  forgotPassword,
  passwordSignIn,
  resetPassword,
  signUp,
  verifyEmail
} from './password-routes'
import { handOffGet, redeem } from './hand-off'
import { relayFor, relayHere } from './relay'
import { detach, googleCallback, googleSignIn } from './google'
import { AUTH_PATHS, type Auth, type AuthConfig, type AuthPaths } from './auth-config'
import { relayRouteOf, withSlash } from './auth-shared'
import { authContext } from './context'

/** Discord sign-in for one site. */
export function createAuth(config: AuthConfig): Auth {
  const c = authContext(config)
  const route = new Map<string, keyof AuthPaths>(
    // Reversed, so where two names share a path the first listed (a site's own) wins.
    (Object.entries(c.paths) as [keyof AuthPaths, string | undefined][])
      .flatMap(([name, path]) => (path === undefined ? [] : [[withSlash(path), name] as const]))
      .reverse()
  )
  return {
    async handle(request, ctx) {
      const url = new URL(request.url)
      const get = request.method === 'GET'
      const post = request.method === 'POST'
      const postOnly = (allow = 'POST'): Response =>
        new Response('Method Not Allowed', { status: 405, headers: { allow } })
      // The password routes answer this site's own pages only: through the
      // Activity's frame every player may arrive from Discord's one address,
      // and would share each rate limit. The Activity signs in with Discord.
      const ownPage = (run: () => Promise<Response>): Promise<Response> =>
        sameOrigin(request, url)
          ? run()
          : Promise.resolve(new Response('Forbidden', { status: 403 }))
      const guarded = (run: () => Promise<Response>): Promise<Response> =>
        fromSite(c, request, url)
          ? run()
          : Promise.resolve(new Response('Forbidden', { status: 403 }))
      // HEAD and OPTIONS stay the site's to answer, on every path.
      if (request.method === 'HEAD' || request.method === 'OPTIONS') return null
      const relayDir = c.paths.relay ?? AUTH_PATHS.relay ?? '/auth/relay/'
      if (c.config.handOff?.relay !== undefined && withSlash(url.pathname).startsWith(relayDir)) {
        const relayRoute = relayRouteOf(url.pathname)
        if (relayRoute === null || withSlash(url.pathname) !== `${relayDir}${relayRoute}/`)
          return null
        return post ? ownPage(() => relayHere(c, request, url, relayRoute)) : postOnly()
      }
      switch (route.get(withSlash(url.pathname))) {
        case 'signIn':
          return get ? signIn(c, url) : null
        case 'callback':
          return get ? callback(c, request, url) : null
        case 'session':
          return get ? session(c, request, url) : null
        case 'signOut':
          return post ? guarded(() => signOut(c, request, url)) : postOnly()
        case 'deleteAccount':
          return post ? guarded(() => deleteAccount(c, request, url)) : postOnly()
        case 'exportAccount':
          if (!c.config.exportAccount) return null
          if (!get) return postOnly('GET')
          return fromPage(c, request)
            ? exportAccount(c, request)
            : new Response('Forbidden', { status: 403 })
        case 'activity':
          if (!c.config.activity) return null
          if (get) return activityClient(c)
          return post ? guarded(() => activityToken(c, request)) : postOnly('GET, POST')
        case 'testSignIn':
          if (!c.config.testSignIn) return null
          return post ? guarded(() => testSignIn(c, request, url)) : postOnly()
        case 'signUp':
          if (!c.config.password) return null
          return post ? ownPage(() => signUp(c, request, url, ctx)) : postOnly()
        case 'passwordSignIn':
          if (!c.config.password) return null
          return post ? ownPage(() => passwordSignIn(c, request, url)) : postOnly()
        case 'forgotPassword':
          if (!c.config.password) return null
          return post ? ownPage(() => forgotPassword(c, request, url, ctx)) : postOnly()
        case 'resetPassword':
          if (!c.config.password) return null
          return post ? ownPage(() => resetPassword(c, request, url, ctx)) : postOnly()
        case 'verifyEmail':
          if (!c.config.password) return null
          return post ? ownPage(() => verifyEmail(c, request)) : postOnly()
        case 'detach':
          if (!c.config.password && !c.config.google) return null
          return post ? guarded(() => detach(c, request)) : postOnly()
        case 'googleSignIn':
          if (!c.config.google) return null
          return get ? googleSignIn(c, url) : null
        case 'googleCallback':
          if (!c.config.google) return null
          return get ? googleCallback(c, request, url) : null
        case 'changePassword':
          if (!c.config.password) return null
          return post ? ownPage(() => changePassword(c, request, url, ctx)) : postOnly()
        case 'handOff':
          if (!c.config.handOff) return null
          // A site that takes hand-offs from the central site gives none: it
          // keeps no passes, and answers neither step of giving.
          if (c.config.handOff.trusts !== undefined && (post || url.searchParams.has('for')))
            return new Response('Not Found', { status: 404 })
          // The POST is the sibling's Worker, which sends no Origin: the
          // pass's verifier is what it shows instead.
          if (get) return handOffGet(c, request, url)
          return post ? redeem(c, request) : postOnly('GET, POST')
        default:
          return null
      }
    },
    relay: (request, ask) => relayFor(c, request, ask),
    async identityOf(request) {
      const raw = readCookie(request, c.sessionCookie)
      if (!raw) return null
      // Never renews: only the session route sets the cookie again.
      const found = await readSession(c.config.sql, raw, c.now(), false, c.tables)
      return found === null ? null : await identityFor(c, found.account)
    }
  }
}
