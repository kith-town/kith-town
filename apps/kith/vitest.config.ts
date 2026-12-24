import path from 'node:path'
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

/**
 * Tests run inside workerd with the real bindings from cloudflare.config.ts: a
 * throwaway D1 with the migrations applied, the two Durable Object classes,
 * and the outbox queue. Nothing here touches Discord or Google.
 */
export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, 'drizzle'))
  return {
    plugins: [
      cloudflareTest({
        config: true,
        miniflare: {
          // The built site: where it is comes from wrangler.config.ts, which this doesn't read.
          assets: { directory: './dist' },
          bindings: { TEST_MIGRATIONS: migrations },
          // The game sites (src/sites.ts) are other Workers, not run here: a test
          // that needs one sets its own stand-in on the env it passes.
          serviceBindings: {
            SALVAGEUNION: () => new Response(null, { status: 503 }),
            DUALITY_TOWN: () => new Response(null, { status: 503 })
          }
        }
      })
    ],
    test: {
      include: ['test/**/*.test.ts'],
      // Vitest empties a stylesheet otherwise, and test/look.test.ts reads ours.
      css: { include: [/web\/src\/styles\.css/] },
      setupFiles: ['./test/setup.ts']
    }
  }
})
