---
'@kithtown/client': minor
'@kithtown/worker': minor
'kithtown': minor
---

A game site can keep a copy of a campaign linked to Kith.town instead of its own: Kith.town sends the whole campaign (name, GM, players, invite, channel) with a number that rises with each change, and the site takes a copy only when its number is higher.

- `KithSite` has two more calls, both optional for now: `campaign(copy)` and `link(ask)`, read with `campaignCopyOf` and `linkAskOf`. A site that has them is no longer called with `seat`, `unseat`, `shown` or `renamed` for the campaigns it links.
- `askKithChange` asks Kith.town for a change (join, leave, remove, rename, hand over, new invite, delete), and answers the new copy or why not, in words. `newestCopy` reads the current one, for a nightly check.
- `siteCampaign` takes `site`, what your site has of the campaign, and then answers its first copy. `KithClient` has `campaignCopy` and `changeCampaign`.
- The contract (`openapi.json`) now has the calls between Kith.town and a game site, Kith.town's own as `webhooks`.
- `fakeKith` answers all of it.
- A copy's `channel` is Kith.town's own. A channel picked on your site, such as the one for dice rolls, stays as it is.
