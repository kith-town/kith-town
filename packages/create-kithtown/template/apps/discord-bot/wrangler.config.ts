import { defineWranglerConfig } from 'wrangler/experimental-config'

/** How `cf` bundles the bot, which it hands to wrangler; the Worker itself is cloudflare.config.ts. */
export default defineWranglerConfig({
  // Issues' stacks point at the source, not the bundle.
  uploadSourceMaps: true
})
