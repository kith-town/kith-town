/**
 * {{name}} on Workers Static Assets: one Worker for the whole site. Every page is
 * pre-rendered, so the script (src/worker/index.ts) runs only for what no file
 * answers. The Astro build reads this and writes what `cf deploy --prebuilt` ships.
 */
import { bindings, type ConfigContext, defineConfig } from 'cf/config'
import { DATABASE } from './database.ts'

/** The modes: a deploy's `production`, and `development` for this computer (`astro dev`). */
const MODES: readonly (string | undefined)[] = ['production', 'development', undefined]

export default defineConfig(({ mode }: ConfigContext) => {
  // A mistyped one throws: falling through would build it for production.
  if (!MODES.includes(mode)) throw new Error(`cloudflare.config.ts: '${mode}' is no mode of ours`)
  return {
    worker: {
      name: '{{worker}}',
      entrypoint: 'src/worker/index.ts',
      compatibilityDate: '2026-07-13',
      compatibilityFlags: ['nodejs_compat'],
      workersDev: true,
      // `www` is attached so a Redirect Rule can 301 it to the apex.
      domains: ['{{domain}}', 'www.{{domain}}'],
      // A miss runs the Worker, which answers the 404 page.
      assets: { notFoundHandling: 'none' },
      // Logs, traces, and Issues, the error tracker. The `workers` gate
      // (gates.config.ts) holds both Workers to the same settings.
      observability: { enabled: true, traces: { enabled: true }, issues: { enabled: true } },
      // What the code reads of these is `SiteEnv` (src/worker/auth.ts).
      env: {
        ASSETS: bindings.assets(),
        // Accounts and sessions, and whatever the site saves next. Its tables are
        // migrations/*.sql, applied by the deploy before the Worker ships.
        SHARED: bindings.d1(DATABASE),
        // At most 30 browser error reports a minute per address. `namespace` is any
        // number no other Worker on the account uses.
        ERROR_REPORT_LIMIT: bindings.rateLimit({
          namespace: '{{rateLimitId}}',
          simple: { limit: 30, period: 60 }
        }),
        // Secrets, both optional: the Discord application's OAuth client. Without them
        // /auth/sign-in/ answers 503. The live Worker's are set by hand and a deploy keeps
        // them; here they are read from apps/web/.dev.vars, and only for `development`,
        // because a deploy stops at a declared secret the Worker lacks.
        ...(mode === 'development'
          ? { DISCORD_CLIENT_ID: bindings.secret(), DISCORD_CLIENT_SECRET: bindings.secret() }
          : {})
      }
    }
  }
})
