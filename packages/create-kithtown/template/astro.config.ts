/**
 * {{name}}: a static Astro site served as Workers Static Assets
 * (wrangler.jsonc). `kithtown/astro` adds /llms.txt, the sitemap, the family's
 * baseline headers, a strict CSP (every inline script the pages run named by hash in
 * public/_headers' script-src) and the build's refusals (dead links, page heads, the 404 page).
 *
 * No /api/info.json yet (`info: false`): turn it on once the site has a game
 * config (kithtown's GameConfig) and a dataset to describe.
 */
import { defineConfig } from 'astro/config'
import kithtown from 'kithtown/astro'
import { llms } from './src/llms'

export const SITE = 'https://{{domain}}'

export default defineConfig({
  site: SITE,
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory' },
  integrations: [
    kithtown({
      game: { name: '{{name}}', site: SITE },
      info: false,
      llms,
      headers: true,
      csp: { hashInlineScripts: true },
      refuse: { notFound: true, head: { require: ['title', 'description', 'canonical'] } }
    })
  ]
})
