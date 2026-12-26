import type { MiddlewareHandler } from 'hono'
import type { Env } from '../env.ts'
import { isSitePage } from '../site-pages.ts'

/** Browsers only ever come back over https. The site's files send the same (public/_headers). */
export const HSTS = 'max-age=63072000; includeSubDomains'

export const strictTransport: MiddlewareHandler = async (c, next) => {
  await next()
  // An asset's headers, and a redirect's, are immutable; a copy takes it.
  c.res = new Response(c.res.body, c.res)
  c.res.headers.set('strict-transport-security', HSTS)
}

/** The file at an address, or the site where there is none. */
export async function siteFile(env: Env, request: Request): Promise<Response> {
  const file = await env.ASSETS.fetch(request)
  return file.status === 404 ? sitePage(env, request) : file
}

/**
 * The site at an address with no file of its own. A page the site has gets the site, and so does
 * an address that is nobody's, with a 404: the site then says "Nothing here" itself. A missing
 * script, stylesheet or picture is a plain 404, never the site's HTML in its place.
 */
export async function sitePage(env: Env, request: Request): Promise<Response> {
  const { pathname } = new URL(request.url)
  const found = isSitePage(pathname)
  if (!found && isFile(pathname))
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-cache' } })
  const headers = new Headers(request.headers)
  // Unconditional: a 304 can't say 404.
  if (!found) {
    headers.delete('if-none-match')
    headers.delete('if-modified-since')
  }
  const site = await env.ASSETS.fetch(
    new Request(new URL('/', request.url), { method: request.method, headers })
  )
  return found || !site.ok ? site : asNotFound(site)
}

/** The site, said to be no page: never kept by a browser as the page's own. */
export function asNotFound(site: Response): Response {
  const out = new Response(site.body, { status: 404, headers: site.headers })
  out.headers.set('Cache-Control', 'no-cache')
  out.headers.delete('etag')
  return out
}

/** Whether an address asks for a file: its last part has an ending. */
const isFile = (pathname: string): boolean => /\.[a-z0-9]+$/i.test(pathname)
