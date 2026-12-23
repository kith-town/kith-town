---
'@kithtown/worker': minor
'@kithtown/client': patch
'kithtown': minor
---

Nobody is sent to a central site that is down. With `handOff.health` (`/healthz`), a "Sign in" button asks the trusted site first and, while it is away, keeps the visitor on your own page with `awayMark`. `readManagedTable` logs an error when Kith.town can't be asked, so it is counted.
