---
'@kithtown/worker': patch
'@kithtown/bot': minor
'kithtown': minor
---

A script that fails to load while the browser is offline no longer reloads the page (`installChunkRecovery`). The import rejects, and the page stays open. Errors from a wallet's injected `window.ethereum` are dropped on every site, so a site need not list them itself.

The bot's dice come from `@randsum/roller` 6.1 and `@randsum/discord` 0.4, so a site on roller 6 no longer installs two of them.
