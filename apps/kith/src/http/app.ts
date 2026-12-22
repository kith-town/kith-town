import type { PersonId } from '../people.ts'
import { Hono } from 'hono'
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifyDiscordRequest } from '@kithtown/bot/verify'
import { legacyRedirect } from './legacy-host.ts'
import { API_HOSTS, tokenDoorFetch } from '../api/token-door.ts'
import { connectServer, readConnectState, serverOfCode } from '../circles/connect.ts'
import { noteSeen } from '../circles/visits.ts'
import { circleToRun } from '../api/v1/circle-routes.ts'
import { bringOnto, SIGN_IN_BUDGET_MS, uncover } from '../backport.ts'
import type { Env } from '../env.ts'
import { handleInteraction } from '../discord/interactions.ts'
import type { Interaction } from '../discord/types.ts'
import {
  NEXT_COOKIE,
  SESSION_COOKIE,
  STATE_COOKIE,
  clear,
  nextCookie,
  nextFromCookie,
  safeNext,
  mintState,
  readCookie,
  stateCookie,
  readLoginToken
} from '../console/cookies.ts'
import { authorizeUrl, exchangeCode, identify } from '../console/oauth.ts'
import {
  ATTACH_COOKIE,
  MERGE_COOKIE,
  attachCookie,
  attachDiscord,
  join,
  mergeCookie,
  readMergeCookie,
  signedInJustNow,
  standInAccountOf
} from '../console/attach.ts'
import {
  endSession,
  kitSessionCookie,
  openKithSession,
  centralOnlySession,
  sessionFrom,
  unconfirmedSession,
  stillHeld,
  renewSession
} from '../console/session.ts'
import { errorPage, loginLinkPage } from '../console/login-link-page.ts'
import {
  HAND_OFF_PATH,
  KIT_AUTH_PATHS,
  kithAuth,
  SIGN_IN_METHODS_PATH,
  SIGN_IN_PAGE,
  SIGNED_IN_PAGE
} from '../console/hand-off.ts'
import { getUser, rememberUser, personOfDiscord } from '../db/users.ts'
import { confirmClaimsFor } from '../hub/interest-claims.ts'
import { ERROR_REPORT_PATH, handleErrorReport } from '@kithtown/worker/errors'
import { track } from '../obs/funnel.ts'
import { deleteUserData, describeReceipt } from '../privacy/delete.ts'
import { feedFor, icsResponse, retiredGameFeedFor, tableFeedFor } from '../ics/feed.ts'
import { feedsPanel, rotateFeedToken } from '../ics/feeds-panel.ts'
import { v1Routes } from '../api/v1/routes.ts'
import { gameAppRoutes, squareIcon } from './game-apps.ts'
import { cardImage } from './social-card.ts'
import { media } from '../cms/client.ts'
import { storedWatch } from '../google/watch.ts'
import { armSync } from '../google/sync.ts'
import { DIRECTORY_HEADERS, directory } from '../api/v1/site.ts'
import { embedCard } from './embed.ts'
import { siteAccounts } from '../sites.ts'

/**
 * The browser's kit session closed: on signing out, and as a new one opens on
 * signing in (as the kit's own sign-in does). Best effort: the cookie is
 * replaced or cleared even if this fails, and the session runs out on its own.
 */
async function closeEarlier(env: Env, cookie: string | undefined): Promise<void> {
  await endSession(env, cookie).catch(error =>
    console.error('sign-in: could not close the earlier session', error)
  )
}

/** A same-origin path with one query parameter set. */
function withQuery(path: string, key: string, value: string): string {
  const url = new URL(path, 'https://kith.invalid')
  url.searchParams.set(key, value)
  return url.pathname + url.search
}

const LEGACY_DIRECTORY = '/api/hub/campaigns'

/** The request's execution context, or none (a test's bare `app.fetch`). */
/**
 * Their campaigns brought onto Kith from the game sites, linked there now they
 * have signed in (`src/backport.ts`). After the answer: never in the sign-in's way.
 */
async function afterSignIn(
  c: { env: Env; executionCtx: unknown },
  userId: PersonId
): Promise<void> {
  // Theirs before the page they land on is drawn; the sites asked after the answer.
  try {
    await uncover(c.env, userId, Math.floor(Date.now() / 1000))
  } catch (error) {
    console.error('backport: uncover at sign-in failed', userId, error)
  }
  // A short share: what it does not reach, the hourly sweep does.
  const work = bringOnto(c.env, userId, new Date(), Date.now() + SIGN_IN_BUDGET_MS)
  const execution = executionOf(c)
  if (execution) execution.waitUntil(work)
}

function executionOf(c: { executionCtx: unknown }) {
  try {
    return c.executionCtx as Parameters<typeof tokenDoorFetch>[2]
  } catch {
    return undefined
  }
}

export function createApp() {
  const app = new Hono<{ Bindings: Env; Variables: { userId: PersonId } }>()

  // api.kith.town is the token door, and nothing else (src/api/token-door.ts).
  app.use('*', async (c, next) => {
    if (API_HOSTS.includes(new URL(c.req.url).hostname))
      return tokenDoorFetch(c.req.raw, c.env, executionOf(c))
    await next()
    return undefined
  })

  app.use('*', async (c, next) => {
    const to = legacyRedirect(c.req.method, new URL(c.req.url))
    if (to) return c.redirect(to, 301)
    await next()
  })

  /**
   * A session in use is renewed for another full term in its second half
   * (`src/console/session.ts`), so somebody who keeps coming back is never asked
   * to sign in again. Skipped when the response already sets the session cookie
   * (a sign-in, a sign-out, a deletion), which always has the last word.
   */
  app.use('*', async (c, next) => {
    await next()
    const raw = readCookie(c.req.header('cookie'), SESSION_COOKIE)
    if (
      !raw ||
      c.req.path.startsWith('/ics/') ||
      c.req.path.startsWith('/media/') ||
      // A background error report is no visit, and must stay cheap.
      c.req.path === ERROR_REPORT_PATH
    )
      return
    if ((c.res.headers.get('set-cookie') ?? '').includes(`${SESSION_COOKIE}=`)) return
    // A response any cache may keep (the public campaign directory) must never
    // carry somebody's session to the next caller.
    if (/\bpublic\b/.test(c.res.headers.get('cache-control') ?? '')) return
    // Only a session that still stands is renewed: never one that a
    // deletion has ended. The answer is already made, so a failure here is
    // reported and never turns it into an error; the next request tries again.
    const fresh = await renewSession(c.env, c.req.header('cookie'), new Date()).catch(error => {
      console.error('session: could not renew', error)
      return undefined
    })
    if (!fresh) return
    // Asset responses come straight from ASSETS.fetch, whose headers are
    // immutable; a copy takes the cookie.
    c.res = new Response(c.res.body, c.res)
    c.res.headers.append('set-cookie', fresh)
  })

  app.get('/healthz', c => c.json({ ok: true, environment: c.env.ENVIRONMENT }))

  // The browser's errors (web/src/observability.ts): logged as Errors, so
  // Workers Issues groups them with the Worker's own. Rate-limited per address.
  app.all(ERROR_REPORT_PATH, c =>
    handleErrorReport(c.req.raw, { app: 'kith', limiter: c.env.ERROR_REPORT_LIMIT })
  )

  // Uploaded media from the MEDIA bucket (a hero, a cover, a sound): the URLs
  // src/cms/content.ts's mediaUrl makes. An upload gets a fresh key, so a copy
  // never changes, and browsers may keep it.
  /** A game's app icon, cut square from its art (src/http/game-apps.ts). */
  app.get('/media/:key/app-icon/:size', c =>
    squareIcon(c.env, c.req.raw, c.req.param('key'), c.req.param('size'))
  )
  // The path before the Kith table was drawn on: apps installed then still ask for it.
  app.get('/media/:key/icon/:size', c =>
    squareIcon(c.env, c.req.raw, c.req.param('key'), c.req.param('size'))
  )
  /** A game's link preview image, cut to 1200x630 from its art (src/http/social-card.ts). */
  app.get('/media/:key/card', c => cardImage(c.env, c.req.raw, c.req.param('key')))

  /** Each game is its own installable app: its manifest, and its pages loaded with it linked. */
  app.route('/games', gameAppRoutes())

  app.get('/media/:key', async c => {
    const file = await media(c.env, c.req.param('key'), c.req.raw)
    if (!file) return c.text('Not found', 404)
    const out = new Response(file.body, file)
    out.headers.set('Cache-Control', 'public, max-age=31536000, immutable')
    out.headers.delete('Set-Cookie')
    return out
  })

  /**
   * Discord interactions. Signature first, always — Discord probes this
   * endpoint with a bad signature and requires a 401 before it will accept
   * the URL, which is why the Worker has to be deployed before cutover.
   */
  app.post('/interactions', async c => {
    const body = await c.req.text()
    const valid = await verifyDiscordRequest({
      // Trimmed: a secret pasted with a trailing newline must not 401 every press.
      publicKey: c.env.DISCORD_PUBLIC_KEY.trim(),
      signature: c.req.header(SIGNATURE_HEADER) ?? null,
      timestamp: c.req.header(TIMESTAMP_HEADER) ?? null,
      rawBody: body
    })
    if (!valid) return c.text('invalid request signature', 401)

    const interaction = JSON.parse(body) as Interaction
    const response = await handleInteraction(interaction, c.env, {
      origin: new URL(c.req.url).origin
    })
    // Where they were seen, so their dashboard knows which servers to ask about roles (src/circles/visits.ts).
    const seen = noteSeen(c.env, interaction, new Date()).catch((error: unknown) =>
      console.warn('noteVisit failed', error)
    )
    const execution = executionOf(c)
    if (execution) execution.waitUntil(seen)
    else await seen
    return c.json(response)
  })

  /**
   * The ICS feeds. **Registered above the console's session middleware on
   * purpose**: a calendar client cannot log in, and these routes must not
   * require a cookie or read one. The token in the path is the only credential
   * they accept, which is why `users.feed_token` is unique and unguessable.
   *
   * An unknown token and a real token asking for a campaign its holder is not on
   * produce byte-identical empty 404s. A 401 here would confirm which tokens are
   * real to whoever is trying them.
   *
   * Nothing on this path writes anything, and nothing on it logs the token.
   */
  app.get('/ics/:feedToken/all.ics', c => ics(c, c.req.param('feedToken')))
  app.get('/ics/:feedToken/campaign/:file', c => {
    /**
     * The extension is stripped here rather than written into the pattern.
     *
     * Hono reads `:id.ics` as a parameter *named* `id.ics` whose value is
     * `umbra.ics` — the dot is part of the name and the suffix is not a literal.
     * The phase-0 stub `/ics/:token.ics` had the same shape and the same silent
     * bug; it never mattered, because it answered 501 without reading the
     * parameter.
     */
    const file = c.req.param('file')
    if (!file.endsWith('.ics')) return c.body(null, 404)
    return ics(c, c.req.param('feedToken'), file.slice(0, -'.ics'.length))
  })
  /** Kept so calendars subscribed to a board game's days stay valid: see retiredGameFeedFor. */
  app.get('/ics/:feedToken/game/:file', async c => {
    const file = c.req.param('file')
    if (!file.endsWith('.ics')) return c.body(null, 404)
    const feed = await retiredGameFeedFor(
      c.env,
      c.req.param('feedToken'),
      file.slice(0, -'.ics'.length)
    )
    if (!feed) return c.body(null, 404)
    const { body, headers } = await icsResponse(c.env, feed, Math.floor(Date.now() / 1000))
    return c.text(body, 200, headers)
  })
  /** A public table's own calendar, for anybody: no token, so it may be cached anywhere (`tableFeedFor`). */
  app.get('/ics/table/:file', async c => {
    const file = c.req.param('file')
    if (!file.endsWith('.ics')) return c.body(null, 404)
    const feed = await tableFeedFor(c.env, file.slice(0, -'.ics'.length))
    if (!feed) return c.body(null, 404)
    const { body, headers } = await icsResponse(c.env, feed, Math.floor(Date.now() / 1000))
    return c.text(body, 200, { ...headers, 'cache-control': 'public, max-age=900' })
  })
  /**
   * Console login, Discord OAuth, `identify` scope and nothing else.
   *
   * The `state` is minted here and set as a short-lived cookie; the callback
   * refuses to exchange anything until the two match. Without it, anybody could
   * hand somebody a callback URL carrying their own code and have the victim's
   * browser log in as them.
   */
  /**
   * Sign in with Kith (`src/console/hand-off.ts`): a game site's visitor comes
   * here for a pass and goes back with it; the site's Worker redeems it here.
   */
  app.on(['GET', 'POST'], [HAND_OFF_PATH, HAND_OFF_PATH.replace(/\/$/, '')], async c => {
    // Back from a sign-in that did not finish (`signin=cancelled`, `failed`):
    // the site's ask to sign in is answered, so the visitor goes back to the
    // site signed out instead of round to Discord again.
    const url = new URL(c.req.url)
    if (c.req.method === 'GET' && url.searchParams.has('signin')) {
      url.searchParams.delete('sign-in')
      url.searchParams.delete('signin')
    }
    const request = c.req.method === 'GET' ? new Request(url, c.req.raw) : c.req.raw
    // A pass only for somebody Kith still holds (their users row as well as
    // the session), as every Kith page asks, or for an account born by email
    // or Google, which has no users row: anyone else asks signed out.
    const cookie = c.req.header('cookie')
    const now = new Date()
    // An address not yet confirmed gets no pass: from a site's button, the
    // visitor waits for it on the account's page, which then comes back here.
    if (
      request.method === 'GET' &&
      url.searchParams.get('sign-in') === '1' &&
      (await unconfirmedSession(c.env, cookie, now))
    )
      return c.redirect(
        `${SIGNED_IN_PAGE}?${new URLSearchParams({ to: `${url.pathname}${url.search}` })}`,
        302
      )
    if (
      request.method === 'GET' &&
      !(await sessionFrom(c.env, cookie, now)) &&
      !(await centralOnlySession(c.env, cookie, now))
    )
      request.headers.delete('cookie')
    const answer = await kithAuth(c.env).handle(request)
    return answer ?? c.text('Not Found', 404)
  })

  /**
   * The kit's email-and-password and Google sign-in (`KIT_AUTH_PATHS`), which
   * make Kith's central accounts. Only these: Kith keeps its own Discord
   * sign-in, sign-out and account deletion.
   */
  /** Which sign-ins the shared sign-in page offers: Google only once its client is set. */
  app.get(SIGN_IN_METHODS_PATH, c =>
    c.json({
      methods:
        c.env.GOOGLE_SIGN_IN_CLIENT_ID && c.env.GOOGLE_SIGN_IN_CLIENT_SECRET
          ? 'email google discord'
          : 'email discord'
    })
  )

  app.on(['GET', 'POST'], KIT_AUTH_PATHS, async c => {
    // Hono throws reading a context it was not given (a test's fetch).
    const ctx = (() => {
      try {
        return c.executionCtx
      } catch {
        return undefined
      }
    })()
    const answer = await kithAuth(c.env).handle(c.req.raw, ctx)
    return answer ?? c.text('Not Found', 404)
  })

  /**
   * The sign-in page a game site's "Sign in with Kith" sends a signed-out
   * visitor to (`SIGN_IN_PAGE`), with `site` and `to`: the site's page
   * (web/src/pages/SignIn.tsx), the kit's shared one, which names the game.
   */
  app.get(SIGN_IN_PAGE, c => c.env.ASSETS.fetch(c.req.raw))

  app.get('/console/login', async c => {
    // Public on purpose: see src/console/link.ts. The state cookie set here is
    // what the callback checks before a code is worth anything.
    const state = mintState()
    c.header('set-cookie', stateCookie(state))
    // The site passes the page it was on; the slash command's link passes
    // nothing and lands on the inbox (the old console address redirects there).
    // `to` from the shared sign-in page's Continue with Discord.
    const next = safeNext(c.req.query('next') ?? c.req.query('to'))
    c.header('set-cookie', next ? nextCookie(next) : clear(NEXT_COOKIE), { append: true })
    // The attach detour's sign-in page offers no Discord (SignIn.tsx); should
    // one come anyway, it would sign them in as a Discord apart from the
    // account they meant to attach it to.
    if (!c.req.query('attach') && next?.startsWith('/console/login'))
      return c.html(
        errorPage(
          'Sign in with your email or Google first',
          'Then attach Discord from your Account page.'
        ),
        409
      )
    // Account's "Attach Discord": the sign-in that follows attaches, not switches.
    // Only for somebody who signed in just now; anybody else signs in first
    // and comes back here, or (attached already) goes back to Account.
    if (c.req.query('attach')) {
      const now = new Date()
      const cookies = c.req.header('cookie')
      const account = await standInAccountOf(c.env, cookies, now)
      if (!account && (await sessionFrom(c.env, cookies, now)))
        return c.redirect(next ?? '/account', 302)
      if (!account || !(await signedInJustNow(c.env, cookies, account, now))) {
        const back = `/console/login?${new URLSearchParams({ attach: '1', to: next ?? '/account' })}`
        return c.redirect(`/sign-in/?${new URLSearchParams({ to: back })}`, 302)
      }
    }
    c.header('set-cookie', c.req.query('attach') ? attachCookie() : clear(ATTACH_COOKIE), {
      append: true
    })
    await track(c.env, 'signin.start', {
      persist: false,
      detail: next?.includes('signup=')
        ? 'from a signup button'
        : next
          ? 'from the site'
          : 'from /console'
    })
    return c.redirect(authorizeUrl(c.env, new URL(c.req.url).origin, state), 302)
  })

  /**
   * Sign in from Discord. `/console` replies, to that person only, with a link
   * carrying a ten-minute token Kith signed for the id Discord told it clicked.
   * Nobody logs in to anything: Discord already knows who they are.
   */
  app.get('/console/login/discord', async c => {
    const token = c.req.query('t')
    const userId = await readLoginToken(c.env, token, new Date())
    if (!userId || !token) return c.html(loginLinkPage(undefined), 400)
    const who = await getUser(c.env, userId)
    return c.html(
      loginLinkPage({
        token,
        name: who?.globalName ?? who?.username ?? 'you',
        next: safeNext(c.req.query('next'))
      })
    )
  })

  app.post('/console/login/discord', async c => {
    // Only from Kith's own page: another site posting a token of its choosing
    // here would sign the visitor in as somebody else.
    if (c.req.header('origin') !== new URL(c.req.url).origin) return c.text('Forbidden', 403)
    const form = await c.req.parseBody()
    const userId = await readLoginToken(
      c.env,
      typeof form.t === 'string' ? form.t : undefined,
      new Date()
    )
    if (!userId) return c.html(loginLinkPage(undefined), 400)
    // Only somebody Kith holds: a link still good after Delete my data signs nobody in.
    const who = await getUser(c.env, userId)
    if (!who) return c.html(loginLinkPage(undefined), 400)
    const opened = await stillHeld(c.env, userId, await openKithSession(c.env, userId, new Date()))
    if (!opened) return c.html(loginLinkPage(undefined), 400)
    await closeEarlier(c.env, c.req.header('cookie'))
    c.header('set-cookie', kitSessionCookie(opened))
    await track(c.env, 'signin.done', { userId, detail: '/console link' })
    await afterSignIn(c, userId)
    if (who.username) {
      try {
        await confirmClaimsFor(c.env, { id: userId, username: who.username })
      } catch (error) {
        console.warn('sign-in: could not confirm interest claims', userId, error)
      }
    }
    return c.redirect(safeNext(typeof form.next === 'string' ? form.next : undefined) ?? '/', 303)
  })

  /**
   * A sign-in a game site's "Sign in with Kith" started that did not finish:
   * back to the hand-off, marked, so the visitor returns to the site signed
   * out rather than stopping on a Kith error page. Undefined for any other.
   */
  const handOffResume = (cookies: string | undefined): string | undefined => {
    const next = nextFromCookie(readCookie(cookies, NEXT_COOKIE))
    return next?.startsWith(HAND_OFF_PATH) ? withQuery(next, 'signin', 'failed') : undefined
  }

  app.get('/console/callback', async c => {
    const code = c.req.query('code')
    const returned = c.req.query('state')
    const expected = readCookie(c.req.header('cookie'), STATE_COOKIE)

    // The state check comes first, before the code is worth anything. One
    // response for every way this can fail: saying which half was wrong tells
    // somebody guessing which half to keep.
    // Pressed Cancel on Discord's page (or Discord refused): back to the page
    // they came from, which offers another way in. Only for this browser's own
    // state, so nobody can bounce somebody else around with a crafted link.
    if (!code && returned && expected && returned === expected && c.req.query('error')) {
      await track(c.env, 'signin.cancelled', { detail: c.req.query('error') ?? null })
      const next = nextFromCookie(readCookie(c.req.header('cookie'), NEXT_COOKIE)) ?? '/'
      c.header('set-cookie', clear(STATE_COOKIE))
      c.header('set-cookie', clear(NEXT_COOKIE), { append: true })
      return c.redirect(withQuery(next, 'signin', 'cancelled'), 302)
    }

    if (!code || !returned || !expected || returned !== expected) {
      c.header('set-cookie', clear(STATE_COOKIE))
      const resume = handOffResume(c.req.header('cookie'))
      if (resume) return c.redirect(resume, 302)
      return c.html(
        errorPage(
          "That sign-in didn't check out",
          'It may have taken too long. Try signing in again.'
        ),
        400
      )
    }

    const origin = new URL(c.req.url).origin
    try {
      const pair = await exchangeCode(c.env, origin, code)
      const user = await identify(pair.accessToken)
      const cookies = c.req.header('cookie')
      if (readCookie(cookies, ATTACH_COOKIE)) {
        const account = await standInAccountOf(c.env, cookies, new Date())
        const attaching =
          account && (await signedInJustNow(c.env, cookies, account, new Date()))
            ? account
            : undefined
        // Signed out on the way (or attached already, or not signed in just
        // now): never quietly sign them in as a Discord person apart from the
        // account they meant.
        if (!attaching) {
          c.header('set-cookie', clear(STATE_COOKIE))
          c.header('set-cookie', clear(ATTACH_COOKIE), { append: true })
          c.header('set-cookie', clear(NEXT_COOKIE), { append: true })
          return c.html(
            errorPage(
              'Sign in again to attach Discord',
              'Your Kith.town sign-in ended on the way. Sign in, then attach Discord from Account.'
            ),
            409
          )
        }
        // Before rememberUser: a profile saved first would look like somebody
        // Kith already knew, and every attach would become a merge offer.
        const attached = await attachDiscord(c.env, attaching, user.id)
        c.header('set-cookie', clear(STATE_COOKIE))
        c.header('set-cookie', clear(ATTACH_COOKIE), { append: true })
        c.header('set-cookie', clear(NEXT_COOKIE), { append: true })
        if (attached === 'taken')
          return c.html(
            errorPage(
              'That Discord is on another account',
              'Another Kith account attached it first. Sign in with that Discord to use it.'
            ),
            409
          )
        const person = await rememberUser(c.env, user)
        await track(c.env, 'signin.done', { userId: person, detail: `attach:${attached}` })
        if (attached === 'merge') {
          c.header('set-cookie', await mergeCookie(c.env, attaching, user.id, new Date()), {
            append: true
          })
          return c.redirect('/account?merge=discord', 302)
        }
        try {
          await confirmClaimsFor(c.env, { id: person, username: user.username })
        } catch (error) {
          console.warn('attach: could not confirm interest claims', person, error)
        }
        await afterSignIn(c, person)
        return c.redirect('/account?attached=discord', 302)
      }
      // Who they are, and nothing to act as them later: Kith keeps no Discord token.
      const person = await rememberUser(c.env, user)
      // Names they left while signed out (an Interested by typed username)
      // are theirs now. Never in the way of the sign-in itself.
      try {
        await confirmClaimsFor(c.env, { id: person, username: user.username })
      } catch (error) {
        console.warn('sign-in: could not confirm interest claims', person, error)
      }

      c.header('set-cookie', clear(STATE_COOKIE))
      const opened = await stillHeld(
        c.env,
        person,
        await openKithSession(c.env, person, new Date())
      )
      // Deleted their data while this sign-in was on its way: nothing to sign in to.
      if (!opened) {
        const resume = handOffResume(c.req.header('cookie'))
        c.header('set-cookie', clear(NEXT_COOKIE), { append: true })
        if (resume) return c.redirect(resume, 302)
        return c.html(
          errorPage('That account was just deleted', 'Sign in again to start afresh.'),
          409
        )
      }
      await closeEarlier(c.env, c.req.header('cookie'))
      c.header('set-cookie', kitSessionCookie(opened), { append: true })
      await track(c.env, 'signin.done', { userId: person, detail: 'discord' })
      await afterSignIn(c, person)
      const next = nextFromCookie(readCookie(c.req.header('cookie'), NEXT_COOKIE))
      c.header('set-cookie', clear(NEXT_COOKIE), { append: true })
      return c.redirect(next ?? '/inbox', 302)
    } catch (error) {
      console.error('console login failed', error)
      await track(c.env, 'signin.failed', { detail: String(error).slice(0, 200) })
      c.header('set-cookie', clear(STATE_COOKIE))
      const resume = handOffResume(c.req.header('cookie'))
      if (resume) {
        c.header('set-cookie', clear(NEXT_COOKIE), { append: true })
        return c.redirect(resume, 302)
      }
      return c.html(
        errorPage("Discord didn't finish that sign-in", 'Try signing in again in a moment.'),
        502
      )
    }
  })

  /**
   * Kith's API (`src/api/v1`), the site's included. It answers everybody, for
   * themselves: what each person sees is `src/hub/visibility.ts`, and what each
   * may do is `canAct`, asked by every route that writes. There is no separate
   * organiser gate any more.
   */
  app.route('/api/v1', v1Routes())
  app.all('/api/v1', c => c.json({ error: { code: 'not_found', message: 'No such route.' } }, 404))
  /**
   * The one address left of the old `/api/hub`: alxjrvs.com's Campaigns section
   * still reads the public list here. The same answer as `/api/v1/directory/campaigns`;
   * it goes once alxjrvs.com reads that instead.
   */
  app.get(LEGACY_DIRECTORY, async c =>
    c.json(await directory(c.env, new URL(c.req.url).origin), 200, DIRECTORY_HEADERS)
  )

  /**
   * The organiser console is retired (phase 11): the dashboard does what it
   * did, under `/api/v1`, and its old pages land on the inbox. Nothing else
   * answers under `/api` now but `/api/v1` and the directory above.
   */
  app.get('/console', c => c.redirect('/inbox', 302))
  app.get('/console/', c => c.redirect('/inbox', 302))
  app.get('/console/index.html', c => c.redirect('/inbox', 302))
  app.all('/api/*', c => c.json({ error: { code: 'not_found', message: 'No such route.' } }, 404))

  /**
   * Delete my data.
   *
   * **Not under `/api/*`.** That gate is the organiser check, and this is the
   * one console action that belongs to everybody: a person who has never been
   * given a role still has data Kith holds, and Discord's terms are about them.
   * So it takes the session cookie and asks nothing else of it.
   *
   * The deleted id is `session.userId` and comes from nowhere else. **The body
   * is not read at all** — an endpoint that accepts an id is an endpoint that
   * erases someone else's data, which is precisely why phase 0 left `DELETE /me`
   * at 405 rather than implementing it.
   *
   * No new deletion code: `deleteUserData` has been the one place since phase 0,
   * and every phase that adds a user-keyed table adds its own delete and its own
   * count there. Phase 6 adds none.
   */
  app.post('/console/me/delete', async c => {
    const session = await sessionFrom(c.env, c.req.header('cookie'), new Date())
    if (!session) return c.json({ error: 'Not signed in. Sign in on the front page.' }, 401)

    const receipt = await deleteUserData(c.env, session.userId)
    // The cookie goes with the row it authenticated. Leaving it set would mean a
    // console that greets somebody it no longer holds anything about.
    c.header('set-cookie', clear(SESSION_COOKIE))
    return c.json({ receipt, said: describeReceipt(receipt) })
  })

  /**
   * The holder's own feed URLs, and the rotate.
   *
   * **Not under `/api/*`**: these are everybody's feeds, not an organiser's
   * page. The id comes off the session cookie and never off the query string — a
   * panel that took an id would be a panel that shows somebody else's
   * credentials.
   */
  app.get('/console/me/feeds', async c => {
    const session = await sessionFrom(c.env, c.req.header('cookie'), new Date())
    if (!session) return c.json({ error: 'Not signed in. Sign in on the front page.' }, 401)

    // The request's own origin, so a copied URL works on the environment it was
    // copied from. A hardcoded host is wrong everywhere but one place, and the
    // person copying it has no way to tell.
    const panel = await feedsPanel(c.env, session.userId, new URL(c.req.url).origin)
    return panel ? c.json(panel) : c.json({ error: 'Kith.town does not know you yet.' }, 404)
  })

  /**
   * The person's accounts on the game sites (Account, "Your game site
   * accounts"): each site asked by its service binding whether this Discord
   * id has an account there. Off the session cookie only, like the feeds.
   */
  app.get('/console/me/sites', async c => {
    const session = await sessionFrom(c.env, c.req.header('cookie'), new Date())
    if (!session) return c.json({ error: 'Not signed in. Sign in on the front page.' }, 401)
    return c.json({ sites: await siteAccounts(c.env, session.userId) })
  })

  /**
   * The merge offered after "Attach Discord" found Kith already knew that
   * Discord as somebody: who, for Account to ask; then the yes. Only for the
   * account the offer was made to, signed in, within its ten minutes.
   */
  app.get('/console/me/merge', async c => {
    const now = new Date()
    const cookies = c.req.header('cookie')
    const offer = await readMergeCookie(c.env, cookies, now)
    const account = await standInAccountOf(c.env, cookies, now)
    if (!offer || offer.accountId !== account) return c.json({ offer: null })
    const who = await getUser(c.env, await personOfDiscord(c.env, offer.discordId))
    if (!who) return c.json({ offer: null })
    return c.json({
      offer: { name: who.globalName ?? who.username ?? 'your Discord', username: who.username }
    })
  })

  app.post('/console/me/merge', async c => {
    if (c.req.header('origin') !== new URL(c.req.url).origin) return c.text('Forbidden', 403)
    const now = new Date()
    const cookies = c.req.header('cookie')
    const offer = await readMergeCookie(c.env, cookies, now)
    const account = await standInAccountOf(c.env, cookies, now)
    if (!offer || offer.accountId !== account)
      return c.json({ error: 'That offer ran out. Attach Discord again.' }, 409)
    const answer = (await c.req.json<{ merge?: unknown }>().catch(() => ({}))) as {
      merge?: unknown
    }
    c.header('set-cookie', clear(MERGE_COOKIE))
    if (answer.merge !== true) return c.json({ merged: false })
    const person = await personOfDiscord(c.env, offer.discordId)
    if (!(await getUser(c.env, person)))
      return c.json({ error: 'That Discord is no longer on Kith.' }, 409)
    if ((await join(c.env, offer.accountId, offer.discordId, true)) !== 'attached')
      return c.json({ error: 'Another account attached that Discord first.' }, 409)
    await track(c.env, 'signin.done', { userId: person, detail: 'attach:merged' })
    const merged = await getUser(c.env, person)
    if (merged?.username)
      try {
        await confirmClaimsFor(c.env, { id: person, username: merged.username })
      } catch (error) {
        console.warn('merge: could not confirm interest claims', person, error)
      }
    await afterSignIn(c, person)
    return c.json({ merged: true })
  })

  app.post('/console/me/feeds/rotate', async c => {
    const session = await sessionFrom(c.env, c.req.header('cookie'), new Date())
    if (!session) return c.json({ error: 'Not signed in. Sign in on the front page.' }, 401)

    const rotated = await rotateFeedToken(c.env, session.userId)
    if (!rotated) return c.json({ error: 'Kith.town does not know you yet.' }, 404)

    // The panel is re-read rather than the new token returned on its own: what
    // somebody needs is the URLs, and handing back a bare credential invites it
    // into a paste buffer that outlives the tab.
    const panel = await feedsPanel(c.env, session.userId, new URL(c.req.url).origin)
    return c.json(panel)
  })

  /**
   * Back from adding Kith's bot to a server (open sign-up, phase 14,
   * src/circles/connect.ts). The state names the circle and the person who
   * asked, and must be theirs; the server is learned only by exchanging the
   * code. Every outcome lands on the circle's Settings, saying how it went.
   */
  app.get('/console/connect/callback', async c => {
    const session = await sessionFrom(c.env, c.req.header('cookie'), new Date())
    const asked = await readConnectState(c.env, c.req.query('state'), new Date())
    if (!session || !asked || asked.userId !== session.userId)
      return c.redirect('/circles?connect=expired', 302)
    const back = (outcome: string) =>
      c.redirect(`/circles/${encodeURIComponent(asked.circleId)}/settings?connect=${outcome}`, 302)
    const code = c.req.query('code')
    // Cancel on Discord's page comes back with an error and no code.
    if (!code) return back('cancelled')
    if (!(await circleToRun(c.env, asked.circleId, session.userId)))
      return c.redirect('/circles?connect=expired', 302)
    const server = await serverOfCode(c.env, new URL(c.req.url).origin, code)
    if (!server) return back('failed')
    return back(await connectServer(c.env, asked.circleId, server.id, session.userId))
  })

  app.post('/console/logout', async c => {
    // The cookie is cleared whatever happens: signing out never fails.
    await closeEarlier(c.env, c.req.header('cookie'))
    c.header('set-cookie', clear(SESSION_COOKIE))
    return c.redirect('/', 302)
  })

  /**
   * Any other old console address (a bookmark, a deep link, its old script)
   * lands on the inbox rather than a 404. Registered after every `/console`
   * route that still answers, so it shadows none of them.
   */
  app.get('/console/*', c => c.redirect('/inbox', 302))

  // Per-campaign ICS feeds. Calendar clients cannot do OAuth, so the token in
  // the path is the only credential — it must be unguessable.

  // A public campaign's card, for any site to frame (src/http/embed.ts).
  app.get('/embed/:slug', c => embedCard(c, c.req.param('slug')))

  /**
   * Discord's terms require a stated privacy policy and a delete-my-data path.
   * The policy is a page; the delete path is a button on the site's Account page
   * page and on `/console` in Discord, because
   * Discord is the only identity Kith has — an unauthenticated HTTP DELETE
   * would be a way to erase someone else's data.
   */
  // Asked for by its clean address: the assets answer `/privacy.html` with a
  // redirect to `/privacy`, which is this route again.
  app.get('/privacy', c =>
    c.env.ASSETS.fetch(new Request(new URL('/privacy', c.req.url), c.req.raw))
  )
  app.delete('/me', c =>
    c.json(
      { error: 'Choose “Delete my data” on your Account page, or run /console in Discord.' },
      405
    )
  )

  /**
   * Google's push. **Above the asset fallback**, or it would be a 404 served
   * from `public/`.
   *
   * The body is never read. Google's push has none, and the day it does it is
   * still a signal rather than data: what changed is whatever the list call
   * says changed, never whatever arrived in a request anybody can send.
   *
   * A push that does not match the stored channel is **404, not 401**. A 401
   * confirms the channel exists to whoever guessed the URL, and the channel id
   * and token are the only things standing between a stranger and the ability
   * to make Kith call Google.
   *
   * Nothing here reaches Google. A flood of pushes costs one D1 insert each and
   * cannot become a flood of API calls — the insert collapses by minute, so a
   * single drag in Google, which produces a burst, becomes one sync.
   */
  app.post('/google/notifications', async c => {
    const channelId = c.req.header('x-goog-channel-id')
    const token = c.req.header('x-goog-channel-token')
    const watch = await storedWatch(c.env)

    if (!watch || !channelId || channelId !== watch.channelId || token !== watch.token) {
      return c.body(null, 404)
    }

    // The handshake Google sends when a channel opens. Acked and ignored: there
    // is nothing to sync yet, and syncing on it would list the whole calendar
    // every time a channel is renewed.
    if (c.req.header('x-goog-resource-state') === 'sync') return c.body(null, 200)

    await armSync(c.env)
    return c.body(null, 200)
  })

  // Console SPA and anything else static.
  app.all('*', c => c.env.ASSETS.fetch(c.req.raw))

  return app
}

/**
 * One feed, or an empty 404.
 *
 * The 404 carries no body and no reason. Both the "no such token" and the "not
 * your campaign" paths reach it, and they have to be indistinguishable.
 */
async function ics(
  c: {
    env: Env
    body: (body: null, status: 404) => Response
    text: (text: string, status: 200, headers: Record<string, string>) => Response
  },
  feedToken: string,
  campaignId?: string
): Promise<Response> {
  const feed = await feedFor(c.env, feedToken, campaignId)
  if (!feed) return c.body(null, 404)

  const { body, headers } = await icsResponse(c.env, feed, Math.floor(Date.now() / 1000))
  return c.text(body, 200, headers)
}
