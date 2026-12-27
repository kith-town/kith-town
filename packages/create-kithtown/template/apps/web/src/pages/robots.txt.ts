import type { APIRoute } from 'astro'
import { robotsTxt } from 'kithtown/api'

/** Open to search engines, closed to AI training; signing in is nothing for a crawler to read. */
export const GET: APIRoute = ({ site }) =>
  new Response(
    robotsTxt({ sitemap: new URL('/sitemap-index.xml', site).href, closed: ['/auth/'] }),
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
  )
