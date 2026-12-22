---
'@kithtown/client': minor
'@kithtown/worker': minor
---

A seat given up, or taken away, is given up everywhere. `KithSite` has a new call, `unseat`: Kith.town sends it when a player leaves the linked campaign there or whoever runs it takes them off, with `leftAt`, when that was: a seat they took on the site since then stands. `SeatInput` has `invitedAt`, when the person, or whoever runs the campaign, chose the seat, so a site can keep somebody who left it since from being seated again, or by a campaign that only started. The client's `leave(campaignId)` gives a seat up through a site's gateway, and `leave(campaignId, { removed: true })` says the site's GM took them off. `seat(campaignId, { invited })` can now say whether the player followed your invite just now (`true`) or only their page opened (`false`): somebody who has left the campaign on Kith.town is refused on the second, not seated again. For a site that says neither, Kith.town goes by whether the site still had them when they left; one without `unseat` keeps them until it has it.
