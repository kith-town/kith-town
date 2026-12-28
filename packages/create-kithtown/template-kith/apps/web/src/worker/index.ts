/**
 * The site's Worker (`cloudflare.config.ts`'s `entrypoint`): the browser's error reports,
 * then Astro, through the Cloudflare adapter, for the pages marked
 * `prerender = false`. `KithSite` is Kith.town's door in. Anything else a Worker exports (a
 * Durable Object, an entrypoint for the bot) goes here.
 */
import { WorkerEntrypoint } from 'cloudflare:workers'
import { handle } from '@astrojs/cloudflare/handler'
import type { CampaignCopy, CopyAnswer, SiteLinkAnswer, SiteLinkAsk } from 'kithtown/client'
import {
  type CharactersInput,
  fromKith,
  type KithPersonInput,
  type KithSite as KithSiteContract,
  type KithSiteProps,
  type SiteAccount,
  type StoppedAnswer
} from 'kithtown/kith/worker'
import { ERROR_REPORT_PATH, handleErrorReport } from 'kithtown/worker/errors'
import type { SiteEnv } from './auth'
import { ACCOUNT_PAGE, kithOf } from './kith'

/**
 * Kith.town's calls to the site, over a service binding only a Worker on this Cloudflare account
 * can make. The kit answers them, once the binding says it is Kith.town's.
 */
export class KithSite extends WorkerEntrypoint<SiteEnv, KithSiteProps> implements KithSiteContract {
  /** Whether somebody has an account here. */
  account(input: KithPersonInput): Promise<SiteAccount> {
    return this.#calls().account(input)
  }
  /** A linked campaign as it is on Kith.town now, whole. */
  campaign(copy: CampaignCopy): Promise<CopyAnswer> {
    return this.#calls().campaign(copy)
  }
  /** Link a campaign here to Kith.town's, or make one, and say what is here. */
  link(ask: SiteLinkAsk): Promise<SiteLinkAnswer> {
    return this.#calls().link(ask)
  }
  /** Who plays which character on a linked campaign now. */
  characters(input: CharactersInput): ReturnType<KithSiteContract['characters']> {
    return this.#calls().characters(input)
  }
  /** The stop sign went up or came down. A site where people play live shows it (`hearKithStop`). */
  async stopped(): Promise<StoppedAnswer> {
    fromKith(this.ctx.props)
    return { ok: true, lifted: [] }
  }

  /** Private (`#`), so it is never offered as a call. */
  #calls() {
    return kithOf(this.env).calls(this.ctx.props, ACCOUNT_PAGE)
  }
}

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
