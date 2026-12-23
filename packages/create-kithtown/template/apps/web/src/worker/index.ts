/**
 * The site's Worker (`cloudflare.config.ts`'s `entrypoint`): the browser's error reports,
 * then Astro, through the Cloudflare adapter, for the pages marked
 * `prerender = false`. Anything else a Worker exports (a Durable Object, an
 * entrypoint for the bot) goes here.
 */
import { handle } from '@astrojs/cloudflare/handler'
import { ERROR_REPORT_PATH, handleErrorReport } from 'kithtown/worker/errors'
import type { SiteEnv } from './auth'

export default {
  fetch(request: Request, env: SiteEnv, ctx: ExecutionContext): Promise<Response> {
    if (new URL(request.url).pathname === ERROR_REPORT_PATH)
      return handleErrorReport(request, { app: 'web', limiter: env.ERROR_REPORT_LIMIT })
    return handle(request as never, env as never, ctx as never) as unknown as Promise<Response>
  }
}
