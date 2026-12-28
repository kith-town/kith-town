/** Every `/api/campaigns/…` address, answered by the Worker as it is asked (`src/worker/campaigns.ts`). */
import { env } from 'cloudflare:workers'
import type { APIRoute } from 'astro'
import { authOf, type SiteEnv } from '../../../worker/auth'
import { handleCampaigns } from '../../../worker/campaigns'

export const prerender = false

export const ALL: APIRoute = async ({ request, locals }) => {
  const site = env as unknown as SiteEnv
  const me = await authOf(site).identityOf(request)
  return handleCampaigns(request, site, me, work => locals.cfContext.waitUntil(work))
}
