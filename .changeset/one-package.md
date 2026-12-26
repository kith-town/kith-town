---
'kithtown': major
'create-kithtown': patch
---

The kit is one package, and what no site used is gone.

| Gone | Instead |
| --- | --- |
| `@kithtown/api`, `astro`, `bot`, `client`, `core`, `gates`, `rules`, `ui`, `worker` on npm | `kithtown/api` and so on; `@kithtown/core` is `kithtown`, `@kithtown/ui/kith/…` is `kithtown/kith/ui/…` |
| `kithtown/ui/arrive`, `kithtown/ui/data-table` (and its CSS), `kithtown/ui/svelte`, `kithtown/kith/ui/managed-by`, `<st-band>` | Nothing: no site used them |
| React wrappers for elements no site draws in React, and Astro wrappers likewise | The element's own tag, after `import 'kithtown/ui/<element>'` |
| `sessionDay`, `sessionHour`, `sessionWhen`, `readListFilter`, `writeListFilter`, `hasPicked`, `holdsWords` | The site's own |
| `KithClient`'s `agenda`, `answerPoll`, `campaigns`, `campaignSessions`, `character`, `circle`, `directory`, `leave`, `roster`, `seat` | `campaignTable`, `changeCampaign`, and the copy `KithSite.campaign` is sent |
| `fakeKith`'s `state.seats`, `state.left`, `state.characters` | `state.seated`, which a test may change |
| Options: auth's `callbackOrigin`, `previewSuffix` and `handOff.relayPages`; `speculationRules`' `eagerness`; `csp.maxInlineScripts`; the pack shelf's `reasonMax`; `dropPhotos`' `isKey`; the gates' `ungated`, `skipDirs`, `sharedKeys`, `testFile` and `initCall` | The default each had |
| `syncKithSeat`, `KithSeatCharacter` | Nothing: Kith.town asks the site who plays whom |

`KithSite.characters` is required. `provision`, `adopt`, `seat`, `unseat`, `seated`, `shown`, `renamed` and `linked` are optional: Kith.town no longer calls them, so a site drops its handlers, and the next major drops them from the type.

New: `kithtown/ui/caret`, where a place in a text area's words is drawn.
