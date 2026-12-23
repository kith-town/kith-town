/**
 * {{name}}'s Discord bot: HTTP interactions on its own Worker. The Discord
 * application's Interactions Endpoint URL is this Worker's workers.dev address.
 */
import { bindings, type ConfigContext, defineConfig } from 'cf/config'

/** The modes: a deploy's `production`, and `development` for this computer (`cf dev`). */
const MODES: readonly (string | undefined)[] = ['production', 'development', undefined]

export default defineConfig(({ mode }: ConfigContext) => {
  // A mistyped one throws: falling through would build it for production.
  if (!MODES.includes(mode)) throw new Error(`cloudflare.config.ts: '${mode}' is no mode of ours`)
  return {
    worker: {
      name: '{{worker}}-discord-bot',
      entrypoint: 'src/worker/index.ts',
      compatibilityDate: '2026-07-13',
      compatibilityFlags: ['nodejs_compat'],
      workersDev: true,
      // The same settings as the site's Worker (the `workers` gate).
      observability: { enabled: true, traces: { enabled: true }, issues: { enabled: true } },
      // What the code reads of these is `Env` (src/worker/env.ts).
      env: {
        // Public, not secrets: the application's id is in its invite link, and the
        // public key only checks Discord's signatures. Both are on its General
        // Information page. The bot needs no token: it answers in its HTTP response.
        DISCORD_APPLICATION_ID: bindings.text(''),
        DISCORD_PUBLIC_KEY: bindings.text('')
      }
    }
  }
})
