import type { Hono } from 'hono'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { HAND_OFF_SITES } from '../hand-off-sites.ts'
import { clear, SESSION_COOKIE } from './cookies.ts'
import { dropDevices } from '../notify/push-devices.ts'
import { endSession, sessionFrom } from './session.ts'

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

/** The browser signing out is notified no more, by the push address it sends with that. Best effort too. */
async function forgetDevice(
  env: Env,
  cookie: string | undefined,
  sent: Promise<unknown>
): Promise<void> {
  try {
    const { device } = ((await sent) ?? {}) as { device?: unknown }
    const session =
      typeof device === 'string' ? await sessionFrom(env, cookie, new Date()) : undefined
    if (session) await dropDevices(env, session.userId, [String(device)])
  } catch (error) {
    console.error('sign-out: could not forget the device', error)
  }
}

/** The page on a game site to go back to; Kith's own front page for a site it does not list. */
function backTo(site: string | undefined, to: string | undefined): string {
  if (site === undefined || !Object.hasOwn(HAND_OFF_SITES, site)) return '/'
  const home = new URL('/', HAND_OFF_SITES[site])
  if (!to?.startsWith('/')) return home.href
  try {
    const page = new URL(to, home)
    return page.origin === home.origin ? page.href : home.href
  } catch {
    return home.href
  }
}

export function signOutRoutes(app: Hono<{ Bindings: Env; Variables: { userId: PersonId } }>): void {
  app.post('/console/logout', async c => {
    // The cookie is cleared whatever happens: signing out never fails.
    await forgetDevice(
      c.env,
      c.req.header('cookie'),
      c.req.json().catch(() => undefined)
    )
    await closeEarlier(c.env, c.req.header('cookie'))
    c.header('set-cookie', clear(SESSION_COOKIE))
    return c.redirect('/', 302)
  })

  // Pages open since before 23 December 2026 still come here: a game site's own on signing
  // out there, sent straight back and still signed in here, and the one that asked "Sign out
  // of Kith.town too?", whose button does what it says. Both can go once those tabs have.
  app.get('/auth/sign-out-from/', c =>
    c.redirect(backTo(c.req.query('for'), c.req.query('to')), 302)
  )
  app.post('/auth/sign-out-from/', async c => {
    if (c.req.header('origin') !== new URL(c.req.url).origin) return c.text('Forbidden', 403)
    await closeEarlier(c.env, c.req.header('cookie'))
    c.header('set-cookie', clear(SESSION_COOKIE))
    c.header('clear-site-data', '"storage"')
    return c.redirect(backTo(c.req.query('for'), c.req.query('to')), 303)
  })
}
