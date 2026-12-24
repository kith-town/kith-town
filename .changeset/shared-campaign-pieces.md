---
'@kithtown/ui': minor
'@kithtown/worker': minor
'kithtown': minor
---

More of what every site's campaign pages share is in the kit, so a site writes only its own words and calls.

- `<st-split>` is the split view for any page: the name, tabs and buttons across the top, a side half that stays in view, and the page beside it. `more` ends the side half and comes after the page on a phone, and `side-waits` holds the side's room while it is read. A page that is not a campaign's uses it in place of `<st-campaign halves>`.
- `<st-kith-tab>` is what a Kith.town tab holds, for a GM and players alike, with the GM's "Show this tab to players" switch. `KithSideReader` (`kithtown/kith/ui/side`) decides when to ask again and what an answer may replace.
- `<st-campaign-people>` lists who runs a campaign and who is in it, for its side and its invite page.
- `<st-first-steps>` is a short list of what to do first. Steps tick off, and the list goes away once they are all done.
- `<st-edit-name>` is a name with a pencil: Enter saves, Escape leaves it as it was.
- `kithPicks`, `kithCampaignName` and `pickOnKith` (`kithtown/kith/worker`) are the steps of starting a campaign with Kith.town, with one set of refusals (`KithStartRefusal`).
