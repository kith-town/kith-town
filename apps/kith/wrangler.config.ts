import { defineWranglerConfig } from 'wrangler/experimental-config'

/** How `cf` bundles Kith's Worker, which it hands to wrangler; the Worker itself is cloudflare.config.ts. */
export default defineWranglerConfig(ctx => ({
  assetsDirectory: './dist',
  uploadSourceMaps: true,
  // Read by @kithtown/core/kith and src/origins.ts; bin/deploy gives the site's build the same.
  define: ctx.mode === 'staging' ? { KITH_ORIGIN: '"https://staging.kith.town"' } : {}
}))
