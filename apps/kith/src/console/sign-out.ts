import type { Hono } from 'hono'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { HAND_OFF_SITE_NAMES, HAND_OFF_SITES } from '../hand-off-sites.ts'
import { clear, SESSION_COOKIE } from './cookies.ts'
import { endSession, sessionFrom } from './session.ts'
import { signOutPage } from './sign-out-page.ts'

/**
 * Where a game site sends the browser once it has signed somebody out there:
 * `?for=<site>&to=<path on it>`. A Discord or Google sign-in on the site went
 * through Kith and left a session here, and the next person's "Sign in" would
 * walk straight back in on it. The site cannot end it with a request of its
 * own: this cookie is `SameSite=Lax`, so only a page load carries it.
 */
export const SIGN_OUT_FROM_SITE = '/auth/sign-out-from/'

/**
 * The browser's kit session closed: on signing out, and as a new one opens on
 * signing in (as the kit's own sign-in does). Best effort: the cookie is
 * replaced or cleared even if this fails, and the session runs out on its own.
 */
export async function closeEarlier(env: Env, cookie: string | undefined): Promise<void> {
  await endSession(env, cookie).catch(error =>
    console.error('sign-in: could not close the earlier session', error)
  )
}

/**
 * Takes away what the pages kept in this browser: writing not saved yet
 * (`web/src/drafts.ts`), and the day or night choice with it. No page of Kith's runs here to do it, as its own Sign out does.
 */
const FORGET = '"storage"'

/** The page on the site to go back to, or undefined for a site Kith does not list. */
function backTo(site: string | undefined, to: string | undefined): URL | undefined {
  if (site === undefined || !Object.hasOwn(HAND_OFF_SITES, site)) return undefined
  const home = new URL('/', HAND_OFF_SITES[site])
  if (!to?.startsWith('/')) return home
  try {
    const page = new URL(to, home)
    return page.origin === home.origin ? page : home
  } catch {
    return home
  }
}

const originOf = (address: string | undefined): string | undefined => {
  try {
    return address === undefined ? undefined : new URL(address).origin
  } catch {
    return undefined
  }
}

export function signOutRoutes(app: Hono<{ Bindings: Env; Variables: { userId: PersonId } }>): void {
  app.post('/console/logout', async c => {
    // The cookie is cleared whatever happens: signing out never fails.
    await closeEarlier(c.env, c.req.header('cookie'))
    c.header('set-cookie', clear(SESSION_COOKIE))
    return c.redirect('/', 302)
  })

  app.get(SIGN_OUT_FROM_SITE, async c => {
    const site = c.req.query('for')
    const back = backTo(site, c.req.query('to'))
    if (site === undefined || back === undefined) return c.redirect('/', 302)
    c.header('cache-control', 'no-store')
    // Only the site itself signs anyone out unasked, and then only once the page has seen
    // that no writing is lost by it. From anywhere else (a stranger's link, a browser that
    // sends no referrer) the visitor is always asked.
    const session = await sessionFrom(c.env, c.req.header('cookie'), new Date()).catch(
      () => undefined
    )
    return c.html(
      signOutPage({
        site: HAND_OFF_SITE_NAMES[site] ?? 'the site',
        action: `${SIGN_OUT_FROM_SITE}?${new URLSearchParams({ for: site, to: `${back.pathname}${back.search}${back.hash}` })}`,
        stay: back.href,
        sent: originOf(c.req.header('referer')) === back.origin,
        person: session?.userId
      })
    )
  })

  app.post(SIGN_OUT_FROM_SITE, async c => {
    if (c.req.header('origin') !== new URL(c.req.url).origin) return c.text('Forbidden', 403)
    await closeEarlier(c.env, c.req.header('cookie'))
    c.header('set-cookie', clear(SESSION_COOKIE))
    c.header('clear-site-data', FORGET)
    return c.redirect(backTo(c.req.query('for'), c.req.query('to'))?.href ?? '/', 303)
  })
}
