import type { GuildGovernor } from './do/guild-governor.ts'
import type { KithSiteBinding } from './sites.ts'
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
   * Cloudflare Images, to cut each game's art into a square app icon
   * (src/http/game-apps.ts). Optional: without it a game's app wears Kith's icon.
   */
  IMAGES?: ImagesBinding
  /**
   * Cloudflare Email, for the stop sign's nameless email to Kith.town
   * (src/hub/safety.ts). Optional: without it, or without STOP_SIGN_EMAIL_TO,
   * the Discord alert still goes and the Inbox says the email didn't.
   */
  EMAIL?: SendEmail
  /**
   * At most 30 browser error reports a minute per address (`ratelimits` in
   * wrangler.jsonc). Bound in tests and `wrangler dev` too, where every request
   * shares one address: a test posts fewer than 30.
   */
  ERROR_REPORT_LIMIT?: RateLimit
  /**
   * The game sites' `KithSite` entrypoints (`src/sites.ts`): a table made here
   * can be made there too. Optional: unbound, the table is made on Kith alone.
   */
  SALVAGEUNION?: KithSiteBinding
  DUALITY_TOWN?: KithSiteBinding

  // Vars
  ENVIRONMENT: 'development' | 'staging' | 'production'
  /**
   * Where Google should push to.
   *
   * A request can be asked for its own origin; the cron cannot — it has no
   * request — and the cron is what opens and renews the channel. So the public
   * hostname is configuration rather than something derived at the callsite.
   */
  PUBLIC_ORIGIN: string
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
  GOOGLE_CALENDAR_ID: string
  GOOGLE_SERVICE_ACCOUNT_EMAIL: string
  GOOGLE_SERVICE_ACCOUNT_KEY: string
  CONSOLE_SESSION_SECRET: string
  /** Where the stop sign's email goes: the organiser's own address. A secret, so it isn't in the repo. */
  STOP_SIGN_EMAIL_TO?: string
  /**
   * A GitHub token that may open issues on kith-town/kith-town, for the hourly
   * feedback sweep (src/feedback.ts). Optional: without it notes wait a week, then go.
   */
  GITHUB_FEEDBACK_TOKEN?: string
}

/**
 * Everything Kith projects outward. Note what is absent: Discord *messages*.
 * Messages are send-only and are never reconciled, so they never ride the queue.
 * `hidden` marks a delete made because its campaign was hidden: void once that shows again.
 */
export type OutboxMessage =
  | { kind: 'gcal.upsert'; sessionId: string }
  | { kind: 'gcal.delete'; sessionId: string; hidden?: true }
  | { kind: 'discord.event.upsert'; sessionId: string }
  | { kind: 'discord.event.delete'; sessionId: string; hidden?: true }
