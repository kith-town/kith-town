---
"kithtown": major
---

The calls Kith.town stopped making are gone from `KithSite`.

| Gone | Instead |
| --- | --- |
| `KithSite`'s `provision`, `adopt` and `linked` | `link` |
| `KithSite`'s `seat`, `unseat`, `seated`, `shown` and `renamed` | The copy `campaign` takes |
| `ProvisionCall`, `AdoptCall`, `SeatInput`, `UnseatInput`, `SeatedInput`, `Seated`, `RenamedInput`, `seatedOf`, `renamedOf` | Nothing: they were those calls' own |
| `KithSite`'s type parameter | Nothing: only those calls used it |

`provisionInput`, `adoptInput` and `shownOf` stay, for the steps a site's `link` and `campaign` take.

Fixed: on `st-campaign-card`, a picked In, Maybe or Out and the players' initials read on any site's colours, light or dark. So does a linked tag on `st-note` when pointed at.
