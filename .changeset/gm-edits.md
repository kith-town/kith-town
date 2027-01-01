---
'kithtown': minor
---

`kithtown/saving` lets a campaign's GM edit a player's sheet directly. `handleGmEdit` (`/d1`) saves each edit to the player's account, marked `GM_EDIT` with the GM as its author, and keeps what the player hides out of it. `createGmCopy` (`/browser`) holds the sheet on the GM's page, and `readGmEdits` reads a sheet's GM edits for its player.
