import type { MiddlewareHandler } from 'hono'
import { legacyRedirect } from './legacy-host.ts'

/**
 * A request at an old hostname goes to kith.town (./legacy-host.ts), and one at an old address of
 * a campaign's to its new one.
 *
 * Campaigns were at `/games` until January 2027. Discord posts, emails, calendars and bookmarks
 * hold those addresses for good, so each one is sent to the same page under `/campaigns`, its
 * query with it (a browser keeps the `#` itself). Browsers ask again after an hour, so one that
 * was sent on isn't stuck should the site ever go back.
 */
export const movedAddress: MiddlewareHandler = async (c, next) => {
  const url = new URL(c.req.url)
  const host = legacyRedirect(c.req.method, url)
  if (host) return c.redirect(host, 301)
  if (!/^\/games(?:\/|$)/i.test(url.pathname) || !['GET', 'HEAD'].includes(c.req.method))
    return next()
  c.header('cache-control', 'public, max-age=3600')
  return c.redirect(`/campaigns${url.pathname.slice('/games'.length)}${url.search}`, 301)
}
