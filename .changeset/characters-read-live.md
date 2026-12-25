---
'@kithtown/worker': minor
'@kithtown/client': minor
'@kithtown/core': minor
'@kithtown/ui': minor
---

A game site can answer `KithSite.characters`: who plays which character on a linked campaign, asked each time Kith.town shows them, so none is copied and none can be out of date. `charactersOf` checks what it is asked. A site with it needs no `syncKithSeat`. Where a site can't say, a seat and a wiki page have `characterAway`, the site's name, and `<st-wiki>` says the character couldn't be loaded.
