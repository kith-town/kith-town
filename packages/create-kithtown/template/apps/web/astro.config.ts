/**
 * {{name}}: every page pre-rendered but sign-in's (src/pages/auth/), and one Worker
 * (src/worker/index.ts), built through the Cloudflare adapter, for what no file answers. `kithtown/astro` adds
 * /api/info.json, /llms.txt, the sitemap, the family's baseline headers, a strict CSP
 * (every inline script the pages run named by hash in public/_headers' script-src) and the
 * build's refusals (dead links, page heads, the 404 page).
 */
import cloudflare from '@astrojs/cloudflare'
import { defineConfig } from 'astro/config'
import { GAME } from 'game-reference/game'
import kithtown from 'kithtown/astro'
import { llms } from './src/llms'

export default defineConfig({
  site: GAME.site,
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory' },
  // Pages pre-render in Node, where the kit's elements render. Images ship as they
  // are built, never resized on request. No sessions but sign-in's own, in D1.
  adapter: cloudflare({ prerenderEnvironment: 'node', imageService: 'passthrough' }),
  session: false,
  integrations: [
    kithtown({
      game: GAME,
      llms,
      headers: true,
      csp: { hashInlineScripts: true },
      refuse: {
        notFound: true,
        head: { require: ['title', 'description', 'canonical'] }
      }
    })
  ]
})
