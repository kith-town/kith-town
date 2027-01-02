---
'kithtown': minor
---

`<st-waiting>`: a count in a game site's header of what waits on somebody in their Kith.town Inbox, and of their characters a GM edited, which lists them when pressed. `answerCampaigns` answers it at `waiting/`, from `kithCampaigns(site).inbox(me)` and the site's own `edits(me)`; `gmEdited(db, accountId)` in `kithtown/saving/d1` reads those. `sawGmEdits` fires `st-gm-edits-seen`, so the count drops at once.

Playing again: `side()` answers `follows`, the site's key for the concluded campaign one was made from, to somebody who was in both, and `<st-campaign-card>` offers the GM who may to play again (`again`, `again-label`).
