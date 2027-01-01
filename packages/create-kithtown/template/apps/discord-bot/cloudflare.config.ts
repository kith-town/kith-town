/**
 * {{name}}'s Discord bot: HTTP interactions on its own Worker. The Discord
 * application's Interactions Endpoint URL is the live Worker's workers.dev address.
 */
import { bindings, type ConfigContext, defineConfig } from 'cf/config'

interface Target {
  readonly name: string
  readonly workersDev: boolean
}

const PRODUCTION: Target = { name: '{{worker}}-discord-bot', workersDev: true }

// Proves the bot builds and deploys. Discord sends every command to the live one.
const STAGING: Target = { name: '{{worker}}-discord-bot-staging', workersDev: false }

/** What a mode builds. A mistyped one throws: falling through would ship it to production. */
function targetOf(mode: string | undefined): Target {
  switch (mode) {
    case 'staging':
      return STAGING
    case 'production':
    case 'development':
    case undefined: // `cf dev`
      return PRODUCTION
    default:
      throw new Error(`cloudflare.config.ts: '${mode}' is no mode of ours (production, staging)`)
  }
}

export default defineConfig(({ mode }: ConfigContext) => {
  const target = targetOf(mode)
  return {
    worker: {
      name: target.name,
      entrypoint: 'src/worker/index.ts',
      compatibilityDate: '2026-07-13',
      compatibilityFlags: ['nodejs_compat'],
      workersDev: target.workersDev,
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
