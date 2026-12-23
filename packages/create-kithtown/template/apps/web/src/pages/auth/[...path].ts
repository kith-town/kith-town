/** Every `/auth/…` address, answered by the Worker as it is asked (`src/worker/auth.ts`). */
import { env } from 'cloudflare:workers'
import type { APIRoute } from 'astro'
import { notFoundPage } from 'kithtown/worker'
import { authOf, type SiteEnv } from '../../worker/auth'

export const prerender = false

export const ALL: APIRoute = async ({ request }) => {
  const site = env as unknown as SiteEnv
  return (await authOf(site).handle(request)) ?? notFoundPage(request, site.ASSETS)
}
