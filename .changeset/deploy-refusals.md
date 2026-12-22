---
"@kithtown/gates": patch
---

`deployPreset` refuses three deploys that could have reached production by mistake: `deploy` and `deploy-bot` with `TARGET=preview`, a site with `builtConfig` but no `site.worker` to check its build against, and a staging `deploy-bot` with no `bot.stagingWorker`.
