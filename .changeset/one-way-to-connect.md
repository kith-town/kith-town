---
"kithtown": major
---

Every game site links, changes and checks its Kith.town campaigns by the same steps. A site says how it stores them in a `KeptCampaigns`, and `linkOnKith`, `changeOnKith` and `checkKithCopies` (`kithtown/kith/worker`) do the rest. `accountsOfKith`, `accountForKith`, `personOnCopy` and `kithKnows` say whose account somebody Kith.town names is, and `fromKith` refuses a `KithSite` call that isn't Kith.town's.

| Gone | Instead |
| --- | --- |
| `provisionInput`, `adoptInput`, `ProvisionInput`, `AdoptInput`, `ProvisionWords` | `linkAskOf`, then `accountForKith` for its GM |
| `shownOf`, `ShownInput` | A copy's `shown` |
| `kithPicks`' list of `held` picks | A function that reads them, called once Kith.town has answered |
| `KithSite`'s `campaign` and `link` left out | Both: every site keeps copies |

The contract (`kithtown/client/openapi.json`) now has `/site-campaign-gone`, `/site-campaign-changed` and the `characters` call. `fakeKith` links a campaign again by the Kith.town campaign it already has, as Kith.town does.
