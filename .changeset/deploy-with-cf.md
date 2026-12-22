---
"@kithtown/gates": minor
"@kithtown/worker": minor
"kithtown": minor
---

`deployPreset({ cf: true })` builds, migrates and deploys a site and its bot with Cloudflare's `cf` from `cloudflare.config.ts`, and the `observability` gate reads that file as well as `wrangler.jsonc`.
