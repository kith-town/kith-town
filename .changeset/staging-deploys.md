---
"@kithtown/gates": minor
"@kithtown/ui": minor
"@kithtown/bot": minor
"@kithtown/core": minor
"@kithtown/client": minor
"kithtown": minor
---

Staging: with `site.staging`, `deployPreset` builds and deploys the site's `env.staging` when `TARGET=staging`, on a database of its own, and refuses rather than fall back to production. `site.builtConfig` makes a deploy check which Worker the build is for. A build that sets `KITH_ORIGIN` links to that Kith.town (`KITH_SITE`) instead of the live one. `postToWebhook`, and `createRelay`'s `webhook`, send every post of a staging bot to one channel.
