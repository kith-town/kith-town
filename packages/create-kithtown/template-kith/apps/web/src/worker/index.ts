/**
 * The site's Worker (`cloudflare.config.ts`'s `entrypoint`): the browser's error reports,
 * then Astro, through the Cloudflare adapter, for the pages marked
 * `prerender = false`. `KithSite` is Kith.town's door in. Anything else a Worker exports (a
 * Durable Object, an entrypoint for the bot) goes here.
 */
import { WorkerEntrypoint } from 'cloudflare:workers'
import { handle } from '@astrojs/cloudflare/handler'
import { type KithSiteProps, kithEntrypoint } from 'kithtown/kith/worker'
import { ERROR_REPORT_PATH, handleErrorReport } from 'kithtown/worker/errors'
import type { SiteEnv } from './auth'
import { ACCOUNT_PAGE, kithOf } from './kith'

/**
 * Kith.town's calls to the site, over a service binding only a Worker on this Cloudflare account
 * can make. The kit answers them, once the binding says it is Kith.town's.
 */
export class KithSite extends kithEntrypoint(
  WorkerEntrypoint<SiteEnv, KithSiteProps>,
  (env: SiteEnv, ctx) => ({
    campaigns: kithOf(env, work => ctx.waitUntil(work)),
    accountPage: ACCOUNT_PAGE
  })
) {}

export default {
  fetch(request: Request, env: SiteEnv, ctx: ExecutionContext): Promise<Response> {
    if (new URL(request.url).pathname === ERROR_REPORT_PATH)
      return handleErrorReport(request, { app: 'web', limiter: env.ERROR_REPORT_LIMIT })
    return handle(request as never, env as never, ctx as never) as unknown as Promise<Response>
  },

  /** Once a night: every linked campaign checked against Kith.town's. */
  async scheduled(_controller: ScheduledController, env: SiteEnv): Promise<void> {
    await kithOf(env).check()
  }
}
