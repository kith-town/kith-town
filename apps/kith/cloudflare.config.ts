import { bindings, type ConfigContext, defineConfig, exports, triggers } from 'cf/config'

/**
 * Kith's Workers: `kith` (kith.town) and, with `--mode staging`, `kith-staging`
 * (staging.kith.town), where every green main lands first (docs/SHIPPING.md). One shape for both,
 * so a new binding reaches both; `PRODUCTION` and `STAGING` hold only what differs. The build's
 * own settings are in wrangler.config.ts.
 */

interface Target {
  readonly name: string
  readonly workersDev: boolean
  readonly domains: string[]
  readonly database: { readonly name: string; readonly id: string }
  readonly bucket: string
  readonly queue: string
  /** Where messages go once the queue's retries are spent. */
  readonly deadLetterQueue: string
  /** Any integer unique on the account; the game sites have their own. */
  readonly rateLimitNamespace: string
  readonly salvageunion: string
  readonly dualityTown: string
  readonly vars: Readonly<Record<string, string>>
}

const PRODUCTION: Target = {
  name: 'kith',
  // On, so nothing pointing at the workers.dev address breaks.
  workersDev: true,
  // kith.town, its two old hostnames, which redirect page loads there (src/http/legacy-host.ts),
  // and the token door, /v1 for anybody's program (src/api/token-door.ts). A deploy creates each
  // one's DNS record and certificate; kith.town and alxjrvs.com have to be zones in this account.
  domains: ['kith.town', 'kith.alxjrvs.com', 'orrey.alxjrvs.com', 'api.kith.town'],
  // D1 databases cannot be renamed, so the database keeps the product's old name.
  database: { name: 'orrey', id: '6d2002e5-7c34-48ee-8177-7d29422160ce' },
  // The bucket EmDash wrote to: Kith keeps it when kith-cms is retired.
  bucket: 'kith-emdash-media',
  queue: 'kith-outbox',
  deadLetterQueue: 'kith-outbox-dlq',
  rateLimitNamespace: '1003',
  salvageunion: 'su-srd',
  dualityTown: 'duality-town',
  vars: {
    // `cf dev` overrides it from .dev.vars.
    ENVIRONMENT: 'production',
    // Where Google pushes calendar notifications. The cron has no request to
    // take an origin from, so it is stated here. Google refuses to deliver to
    // an unverified domain — this hostname has to be verified once in the
    // Google console before a real channel can be opened, which is not code and
    // no test can stand in for it.
    PUBLIC_ORIGIN: 'https://kith.alxjrvs.workers.dev',
    // #alerts in Kith.town's server: Kith's own trouble (src/obs/tell-admin.ts).
    // Left out of staging on purpose, so its trouble never lands there.
    ALERTS_CHANNEL_ID: '1584932099792830495'
  }
}

// Storage of its own, Discord by one channel's webhook, bound to the game sites' staging Workers
// and never to a live one.
const STAGING: Target = {
  name: 'kith-staging',
  workersDev: false,
  domains: ['staging.kith.town', 'api.staging.kith.town'],
  database: { name: 'kith-staging', id: '957ed674-0c84-4e8c-a25b-3c93af0faf87' },
  bucket: 'kith-media-staging',
  queue: 'kith-outbox-staging',
  deadLetterQueue: 'kith-outbox-staging-dlq',
  rateLimitNamespace: '2003',
  salvageunion: 'su-srd-staging',
  dualityTown: 'duality-town-staging',
  vars: { ENVIRONMENT: 'staging', PUBLIC_ORIGIN: 'https://staging.kith.town' }
}

/** What a mode builds. A mistyped one throws: falling through would ship it to production. */
function targetOf(mode: string | undefined): Target {
  switch (mode) {
    case 'staging':
      return STAGING
    case 'production':
    case undefined: // `cf dev`, and a plain `cf build`
    case 'test': // vitest
      return PRODUCTION
    default:
      throw new Error(`cloudflare.config.ts: '${mode}' is no mode of Kith's (production, staging)`)
  }
}

/** The outbox's tries; `MAX_RETRIES` in src/queue/consumer.ts says the same. */
const MAX_RETRIES = 5

export default defineConfig((ctx: ConfigContext) => {
  const target = targetOf(ctx.mode)
  return {
    worker: {
      name: target.name,
      entrypoint: 'src/index.ts',
      // Newest date the test pool's workerd accepts; bump when @cloudflare/vitest-plugin does.
      compatibilityDate: '2026-08-22',
      compatibilityFlags: ['nodejs_compat'],
      workersDev: target.workersDev,
      domains: target.domains,
      // Workers Issues groups this Worker's errors (uncaught throws, 5xx,
      // console.error) so they can be watched; source maps point them at src/.
      // Traces follow a slow request through D1 and the Discord API.
      observability: { enabled: true, issues: { enabled: true }, traces: { enabled: true } },

      // The site (web/, built by Vite into dist/) is a static SPA served from the
      // same origin as the API. `bun run build` has to run before a deploy.
      //
      // With SPA fallback on, a browser *navigation* to a path no file matches is
      // answered with index.html without the Worker ever seeing it. The paths below
      // are the Worker's own pages and redirects, so they go to the Worker first.
      assets: {
        notFoundHandling: 'single-page-application',
        runWorkerFirst: [
          '/api/*',
          // The console is retired, but its addresses aren't: sign-in, feeds and
          // logout still answer, and every other one redirects to the inbox.
          '/console',
          '/console/*',
          '/interactions',
          '/ics/*',
          // A circle's public page, for its own link preview.
          '/c/*',
          '/google/*',
          '/healthz',
          // The browser's error reports (src/http/app.ts).
          '/__errors',
          '/media/*',
          // Each game's pages arrive with its own app manifest linked (src/http/game-apps.ts).
          '/games/*',
          '/privacy',
          // A campaign card for other sites to embed (src/http/embed.ts).
          '/embed/*',
          '/me',
          // Sign in with Kith: the game sites' hand-off, and the sign-in page their
          // button sends a signed-out visitor to (src/console/hand-off.ts).
          '/auth/*',
          '/sign-in',
          '/sign-in/',
          // The token door answers on api.kith.town (src/api/token-door.ts): its
          // root and /v1 must reach the Worker. On kith.town the Worker hands "/"
          // straight back to the assets.
          '/',
          '/v1',
          '/v1/*'
        ]
      },

      triggers: [
        // One cron; src/cron/scheduled.ts derives the hourly and daily work from
        // the time. Workers Free allows five cron triggers per *account*.
        triggers.scheduled({ schedule: '* * * * *' }),
        triggers.queue({
          name: target.queue,
          deadLetterQueue: target.deadLetterQueue,
          maxBatchSize: 10,
          maxBatchTimeout: 10,
          maxRetries: MAX_RETRIES,
          // Seconds between tries, so five retries outlast a short D1, Discord or
          // Google failure instead of all landing inside it.
          retryDelay: 60
        })
      ],

      env: {
        ...Object.fromEntries(
          Object.entries(target.vars).map(([name, value]) => [name, bindings.text(value)])
        ),
        DB: bindings.d1(target.database),
        // Uploaded media, served at /media/<key> (src/cms/client.ts).
        MEDIA: bindings.r2({ name: target.bucket }),
        // Outbound projection only: Google Calendar and Discord *scheduled events*.
        // Discord messages are send-only and never queued for reconciliation.
        OUTBOX: bindings.queue({ name: target.queue }),
        // Cloudflare Email Sending (kith.town is onboarded, so any recipient): the
        // stop sign's nameless email to Kith.town (src/hub/safety.ts; the address is the
        // STOP_SIGN_EMAIL_TO secret, not written here), and the sign-in's reset and
        // confirm links (src/console/hand-off.ts).
        EMAIL: bindings.sendEmail({}),
        // Cuts each game's art into a square icon for its installable app
        // (src/http/game-apps.ts). Cached per upload, so a handful of cuts a month.
        IMAGES: bindings.images({}),
        // At most 30 browser error reports a minute per address.
        ERROR_REPORT_LIMIT: bindings.rateLimit({
          namespace: target.rateLimitNamespace,
          simple: { limit: 30, period: 60 }
        }),
        // The game sites' KithSite entrypoints (src/sites.ts): a table made here can
        // be made there too. Each site checks the `caller` prop; both bind Kith's
        // KithGateway the other way.
        SALVAGEUNION: bindings.worker({
          worker: target.salvageunion,
          exportName: 'KithSite',
          props: { caller: 'kith' }
        }),
        DUALITY_TOWN: bindings.worker({
          worker: target.dualityTown,
          exportName: 'KithSite',
          props: { caller: 'kith' }
        }),
        GUILD: bindings.durableObject({ worker: target.name, exportName: 'GuildGovernor' }),
        SESSION_LOCK: bindings.durableObject({ worker: target.name, exportName: 'SessionLock' }),
        POLL_LOCK: bindings.durableObject({ worker: target.name, exportName: 'PollLock' }),
        ASSETS: bindings.assets()
      },

      // The Durable Objects' classes. Removing one here deletes its data on the next deploy.
      exports: {
        GuildGovernor: exports.durableObject({ storage: 'sqlite' }),
        SessionLock: exports.durableObject({ storage: 'sqlite' }),
        PollLock: exports.durableObject({ storage: 'sqlite' })
      }
    }
  }
})
