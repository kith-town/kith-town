---
'@kithtown/gates': minor
'@kithtown/worker': minor
'create-kithtown': minor
---

A page stays styled through a deploy. `kithtown gates carry-assets` (`site.carry` in `deployPreset`) keeps the last release's hashed files in the next one for a day, and `firstLoadHeadScript()` reloads a page whose own stylesheet or script a deploy is still bringing.
