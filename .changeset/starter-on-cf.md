---
"create-kithtown": minor
---

A new site builds and deploys with `cf`, Cloudflare's command line tool. `cloudflare.config.ts` replaces `wrangler.jsonc` in the site and its bot, on Astro 7.5 and its Cloudflare adapter 15, and the database's id is written once, in `apps/web/database.ts`. wrangler stays only to bundle the bot, which `cf` hands to it. There is no `bun run types` any more: the bindings the code reads are typed by hand beside it.
