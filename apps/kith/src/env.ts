import type { GuildGovernor } from './do/guild-governor.ts'
import type { KithSiteBinding } from './sites/index.ts'
import type { PollLock } from './do/poll-lock.ts'
import type { SessionLock } from './do/session-lock.ts'

export interface Env {
  // Bindings
  DB: D1Database
  OUTBOX: Queue<OutboxMessage>
  ASSETS: Fetcher
  GUILD: DurableObjectNamespace<GuildGovernor>
  SESSION_LOCK: DurableObjectNamespace<SessionLock>
  POLL_LOCK: DurableObjectNamespace<PollLock>
  /**
   * Uploaded media (heroes, covers, sounds), served at `/media/<key>`. The
   * bucket EmDash wrote them to, which Kith kept when EmDash was retired.
   * Optional: without it there are no media (local dev).
   */
  MEDIA?: R2Bucket
  /**
   * The nightly copies of the three sites' databases (docs/RESTORING.md at the repo root).
   * Production only, and only to see that last night's is there.
   */
  DB_COPIES?: R2Bucket
  /**
   * Cloudflare Images, to cut each game's art into a square app icon
   * (src/http/game-apps.ts). Optional: without it a game's app wears Kith's icon.
   */
  IMAGES?: ImagesBinding
  /**
   * Cloudflare Email, for the stop sign's email to the game's GM
   * (src/hub/safety.ts) and the emails people turn on. Optional: without it
   * the Discord alert and the Inbox still have the stop sign.
   */
  EMAIL?: SendEmail
  /**
   * At most 30 browser error reports a minute per address (`ratelimits` in
   * cloudflare.config.ts). Bound in tests and `cf dev` too, where every request
   * shares one address: a test posts fewer than 30.
   */
  ERROR_REPORT_LIMIT?: RateLimit
  /**
   * The game sites' `KithSite` entrypoints (`src/sites/index.ts`): a table made here
   * can be made there too. Optional: unbound, the table is made on Kith alone.
   */
  SALVAGEUNION?: KithSiteBinding
  DUALITY_TOWN?: KithSiteBinding

  /**
   * This Worker's own default entrypoint, where `placement` holds (`src/gateway/near.ts`).
   * Optional: unbound, `KithGateway` answers where it was asked.
   */
  SELF?: Fetcher

  // Vars
  ENVIRONMENT: 'development' | 'staging' | 'production'
  /**
   * The Discord channel Kith's own trouble is said in, #alerts in its server
   * (`tellKithOnce`, src/obs/tell-admin.ts). Used in production
   * only, and unset on staging: elsewhere the first circle's admin is told.
   */
  ALERTS_CHANNEL_ID?: string
  /** Who the stop sign's email comes from. Defaults to kith@kith.town. */
  EMAIL_FROM?: string

  // Secrets
  DISCORD_APPLICATION_ID: string
  DISCORD_PUBLIC_KEY: string
  DISCORD_BOT_TOKEN: string
  /**
   * Staging only: the webhook of the one channel everything staging sends to Discord goes to
   * (src/discord/staging.ts). Staging holds no `DISCORD_BOT_TOKEN`, and would not use one.
   */
  DISCORD_WEBHOOK_URL?: string
  DISCORD_CLIENT_SECRET: string
  DISCORD_GUILD_ID: string
  /**
   * Sign in with Google (`src/console/hand-off.ts`): its OAuth client, whose
   * redirect URI is https://kith.town/auth/google/callback/. Unset, Google
   * sign-in is not offered.
   */
  GOOGLE_SIGN_IN_CLIENT_ID?: string
  GOOGLE_SIGN_IN_CLIENT_SECRET?: string
  CONSOLE_SESSION_SECRET: string
  /**
   * What notifications to people's devices are signed with (`src/notify/web-push.ts`): a P-256
   * pair as `<public>.<private>`, which `bun scripts/push-key.ts` makes. Optional: unset, nobody is
   * offered them. Changed, every device has to be added again.
   */
  PUSH_KEY?: string
}

/**
 * Everything Kith projects outward. Note what is absent: Discord *messages*.
 * Messages are send-only and are never reconciled, so they never ride the queue.
 * `hidden` marks a delete made because its campaign was hidden: void once that shows again.
 */
export type OutboxMessage =
  | { kind: 'discord.event.upsert'; sessionId: string }
  | { kind: 'discord.event.delete'; sessionId: string; hidden?: true }
