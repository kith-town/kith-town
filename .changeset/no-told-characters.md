---
'@kithtown/worker': major
'@kithtown/client': patch
---

`syncKithSeat` and `KithSeatCharacter` are gone, and `KithSite.characters` is required: Kith.town asks a game site who plays whom each time it shows them, so a site tells it nothing. A site that still calls `syncKithSeat` drops the call; until it does, Kith.town answers it and changes nothing.
