/** `/campaigns/<id>/`: every campaign's address is one page, which reads its own (`./campaign.astro`). */
import { env } from 'cloudflare:workers'
import type { APIRoute } from 'astro'
import type { SiteEnv } from '../../worker/auth'

export const prerender = false

export const GET: APIRoute = ({ request }) =>
  (env as unknown as SiteEnv).ASSETS.fetch(new URL('/campaigns/campaign/', request.url).href)
