---
'@kithtown/client': minor
'@kithtown/worker': minor
---

A player's character reaches Kith.town before their campaign starts there: `syncKithSeat` now finds the seat of somebody signed up to a campaign still being set up, with its sheet. `syncKithSeat(…, null)` takes the site's own character off the seat of a player who plays none any more, and leaves one from elsewhere. A roster's `Seat` says on the player's own, as `characterSite`, which game site the character is from, and leaves out `sheetUrl` wherever it leaves out the person.
