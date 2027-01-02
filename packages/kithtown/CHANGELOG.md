# kithtown

## 10.5.0

### Minor Changes

- [#634](https://github.com/kith-town/kith-town/pull/634) [`2e51896`](https://github.com/kith-town/kith-town/commit/2e518967bf68d03bb5054274685dfec38b669e2b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `kithCampaigns(site).out(me, id)` and `GET <id>/kith/out/`: for a campaign's GM, which players said Out on Kith.town to the session being played now. Null for a campaign that isn't on Kith.town, whose GM says it on the site.
  
  `ManagedTable.held` (and `held` in the sessions `/v1` answers): a session that started while it was on hold, until its end.

### Patch Changes

- [#635](https://github.com/kith-town/kith-town/pull/635) [`48a9f62`](https://github.com/kith-town/kith-town/commit/48a9f629faa3ba068492ff8905097ccbe250f68c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-roll-list>` keeps the words of a result whole on a phone.

## 10.4.0

### Minor Changes

- [#632](https://github.com/kith-town/kith-town/pull/632) [`4b4558c`](https://github.com/kith-town/kith-town/commit/4b4558c15858d5e0669c9835cfe2ad2a1298cb2a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Four pieces for what happens between sessions.
  
  - `<st-hear-how>` (`kithtown/kith/ui/hear-how`) asks a player how they want to hear about sessions. `kithCampaigns` has `hearing`, and `answerCampaigns` answers `GET` and `PUT <campaign>/kith/hearing/`.
  - `<st-link-dialog existing>` puts a campaign made before Kith.town on it. `kithCampaigns` has `bring`, and `answerCampaigns` answers `POST <campaign>/kith/link/`.
  - `<st-roll-list>` (`kithtown/ui/roll-list`) is a campaign's rolls, by day.
  - `<st-gm-edits>` (`kithtown/ui/gm-edits`) says what a GM changed on a sheet while its player was away, with `unseenGmEdits` and `sawGmEdits` in `kithtown/saving/browser`.

## 10.3.0

### Minor Changes

- [#628](https://github.com/kith-town/kith-town/pull/628) [`5081a96`](https://github.com/kith-town/kith-town/commit/5081a96a4c7b0544c2ecb7a732593b3afba0c9f0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `kithtown/saving` lets a campaign's GM edit a player's sheet directly. `handleGmEdit` (`/d1`) saves each edit to the player's account, marked `GM_EDIT` with the GM as its author, and keeps what the player hides out of it. `createGmCopy` (`/browser`) holds the sheet on the GM's page, and `readGmEdits` reads a sheet's GM edits for its player.

## 10.2.1

### Patch Changes

- [#626](https://github.com/kith-town/kith-town/pull/626) [`ee82d4f`](https://github.com/kith-town/kith-town/commit/ee82d4f85a24d389e5d5b5ecf3d4fbceb98f7ebf) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A new campaign links on its first try when Kith.town's own send of it lands first, and is never taken for one that is gone. `ABANDONED_VIEW_TRANSITIONS` also drops Chrome's "Skipped ViewTransition due to document being hidden".

## 10.2.0

### Minor Changes

- [#623](https://github.com/kith-town/kith-town/pull/623) [`2b44f14`](https://github.com/kith-town/kith-town/commit/2b44f147cd0eaa096915902f9f55680588fabfb8) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `kithtown/saving` covers a site that saves over its own socket: `createQueue` can set a declined edit aside while later ones carry on (`declined`, `aside`), keep questions beside the waiting edits (`asksAside`) and merge games that name things by their place (`align`). `entityLog`, `takenBack` and `madeAgain` are a change log, its undo, and an edit made again on a newer copy.

- [#624](https://github.com/kith-town/kith-town/pull/624) [`3eab9d7`](https://github.com/kith-town/kith-town/commit/3eab9d70e548cfc74fa78312e2c507de44c22eaf) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `kithtown/saving`: `createQueue` takes `together`, for an edit whose values belong together, as a payment and what it paid for: where one of them was changed elsewhere, all of it is set aside. An edit made on a copy without the one that waits no longer folds into it, which lost what the first had put in the same list.

## 10.1.0

### Minor Changes

- [#621](https://github.com/kith-town/kith-town/pull/621) [`a6100a1`](https://github.com/kith-town/kith-town/commit/a6100a1066016f7dac1f59f9998385f0704ff75d) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `askWhichToKeep()` (`kithtown/ui/save-ask`) asks the player which value to keep when two devices changed one, for every list saved with `kithtown/saving/browser`. A saved list now also takes up what an older version of a site's page saved without hearing back, or changed on top of a waiting edit, and reads nothing again once the player has signed out.

## 10.0.0

### Major Changes

- [#617](https://github.com/kith-town/kith-town/pull/617) [`4ba4020`](https://github.com/kith-town/kith-town/commit/4ba4020141a5577758bf70dd1575cd9ddfd9233d) Thanks [@alxjrvs](https://github.com/alxjrvs)! - One Kith.town connection for every game site, and nothing in the kit that no site uses.
  
  **A site's campaigns go through `kithCampaigns(site)`** (`kithtown/kith/worker`), which now does all of it: joining, leaving, renaming, invites, taking a player off, deleting, a campaign's Kith.town side, safety tools and wiki, and an account that goes. It takes whoever asks as `{ accountId, discordId, name }` (sign-in's identity) and throws one error, `CampaignRefusal`, with words for the reader that a site may replace (`CampaignSite.words`). `answerCampaigns` answers the same over HTTP, and `kithEntrypoint` is the class a site's `KithSite` extends. `stopsInD1` keeps the stop sign on a site with no live rooms, over the new `KITH_STOPS_SQL` table.
  
  A `CampaignSite` needs four more functions, `rename`, `unseat` and `end` for a campaign Kith.town doesn't keep, and `stops`. New and optional: `runner`, `words`, `unnamed`, `invites` (whose `seat` is told the site's own code they followed, or null for Kith.town's), `stillNaming`, `waitUntil`.
  
  | Gone | Instead |
  | --- | --- |
  | `siteGateway`, `kithTableOf`, `readKithTable` | `kithCampaigns(site).side` |
  | `answerKithSession` | `.answer` |
  | `kithSafety`, `safetyChangeOf` | `.safety` |
  | `answerKithWiki` | `.wiki` |
  | `change`, `cameOff`, `settle`, `personOn`, `forget`, `ofInvite` on `kithCampaigns` | `.join`, `.leave`, `.remove`, `.rename`, `.newInvite`, `.end`, `.invited` |
  | `kithPicks`, `pickOnKith`, `kithCampaignName`, `linkKithTable` | `.look`, `.start`, `.startWith`, `.link` |
  | `forgetKithCharacters` | `.forgetCharacters` |
  | `kithSiteAnswer`, `fromKith`, `stoppedOf`, `charactersOf`, `campaignCopyOf`, `linkAskOf` | `kithEntrypoint` |
  | `accountsOfKith`, `accountForKith`, `personOnCopy` | Nothing: the kit finds the accounts |
  | `KithRefusal`, `KithStartRefusal`, `ProvisionRefusal` | `CampaignRefusal` |
  | `streamCharacter`, `StreamCharacter` and the `STREAM_…` limits (`kithtown/core`) | The site's own. `vellumUrl` takes any character as an object |
  | `<st-edit-name>`, `<st-first-steps>`, `<st-campaign-people>` (`kithtown/ui/edit-name`, `kithtown/ui/first-steps`, `kithtown/kith/ui/people`) | Nothing: no site showed them |
  | `sharesSql` and the share helpers (`kithtown/worker/backup`) | Nothing: no site used them |
  | `accountForPerson`, `accountIdOfPerson`, `isDiscordId`, `refreshProfile` (`kithtown/worker/auth`) | Nothing: sign-in keeps them to itself |
  | `textFloor` (`kithtown/gates`), `branchOf`, `commitOf`, `onlyOn` (`kithtown/gates/workers-builds`) | Nothing: no site used them |
  | `kithCampaignId` (`kithtown/client`), `searchWordStem` (`kithtown/core`), `RELAY_POST_ALERT_PATH` (`kithtown/bot/relay`) | Nothing: no site used them |
  
  **A game site's name is plain text in the published contract** (`kithtown/client`), so a new site needs no kit release.
  
  **`bun create kithtown`** writes a site with staging (a green `main` goes there, and production ships by hand), the live sites' watch jobs (a nightly run, a check that the live site answers, an alert when `main` goes red), and, with `--kith`, campaign routes that are the kit's and a stop sign on the campaign's page. Every kit change now makes two new sites, installs them and runs their gates.

### Minor Changes

- [#616](https://github.com/kith-town/kith-town/pull/616) [`3ee30a4`](https://github.com/kith-town/kith-town/commit/3ee30a42945b4ed62339d54f5599b67a5daf434e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Links to a campaign on Kith.town go to its new address, `https://kith.town/campaigns/<id>`.

- [#618](https://github.com/kith-town/kith-town/pull/618) [`7e50747`](https://github.com/kith-town/kith-town/commit/7e50747f4991b1b4875533685999c04d7f208f59) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `kithtown/saving`: one way to save for every site. Each change is kept as an edit, waits on the device until the account has it, counts once however often it is sent, and is merged with what other devices changed. Where two changed one value, the player is asked. `kithtown/saving/browser` keeps a list (`createSavedList`) or any queue of edits (`createQueue`), and `kithtown/saving/d1` is the Worker's side, with a log of every edit.

## 9.1.0

### Minor Changes

- [#613](https://github.com/kith-town/kith-town/pull/613) [`0f1a503`](https://github.com/kith-town/kith-town/commit/0f1a503290d573bd17bb4c195484fbe01093784e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Joining a campaign that Kith.town keeps takes a game site far fewer trips to its database. A copy's people are looked up in one read, however many they are, and what doesn't wait on anything else is asked at once. `CampaignSite.waitUntil` is new and optional: with it, somebody's own change answers them once the campaign has it, and its Discord channel, and whether it shows, are written after. `comeIn` says whether any campaign was waiting for them.

## 9.0.0

### Major Changes

- [#609](https://github.com/kith-town/kith-town/pull/609) [`0e2a149`](https://github.com/kith-town/kith-town/commit/0e2a149e1f6b0778e90afce73741858adca17f6d) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Campaigns may share a Discord channel. `kithCampaigns` binds the one Kith.town gives a campaign whether or not another has it, and a site keeps its channels by channel and campaign. `kithtown/bot/relay` takes a `game` with `events`, as it does with `stop`, to name the campaign in a shared channel.
  
  | Gone | Instead |
  | --- | --- |
  | `SiteChannels.holder(channelId)` | `has(id, channelId)`: whether that campaign has it already |

## 8.2.0

### Minor Changes

- [#600](https://github.com/kith-town/kith-town/pull/600) [`70c66b1`](https://github.com/kith-town/kith-town/commit/70c66b10b5778fcb65d2f320da24d82fe37a3972) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A game site joins Kith.town one way. `kithCampaigns(site)` in `kithtown/kith/worker` keeps a site's campaigns there: it starts, links, changes, hands over, hides and lets go of one, takes Kith.town's copies, binds its Discord channel, answers the `KithSite` calls and checks them nightly, over the tables of `KITH_CAMPAIGNS_SQL`. A site brings a `CampaignSite`, what is its own. `<st-hand-over>` (`kithtown/kith/ui/hand-over`) lets a GM hand a campaign to one of its players. `bun create kithtown <domain> --kith` writes a site that is connected already. The `observability` gate reads past an Astro `<script />` that closes itself.

- [#601](https://github.com/kith-town/kith-town/pull/601) [`cc0030b`](https://github.com/kith-town/kith-town/commit/cc0030be5d1981fe67bac8d1f84277235d18c4a7) Thanks [@alxjrvs](https://github.com/alxjrvs)! - One page to the next with nothing blank between them: `kithtown/ui/page-change.css` fades the page left off the new one, and `kithtown/ui/page-change` holds it until an app's page is whole. Speculation rules take `prefetchOnly`, for an app's pages: fetched ahead, never drawn before the click. A page drawn ahead of a click counts as a view only once it is opened.

### Patch Changes

- [#602](https://github.com/kith-town/kith-town/pull/602) [`5379202`](https://github.com/kith-town/kith-town/commit/537920273bebb040c476ab6900f4fc105216942f) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The `observability` gate reads an `.astro` page's scripts in one pass, whatever case their tags are in.

- [#603](https://github.com/kith-town/kith-town/pull/603) [`98f6781`](https://github.com/kith-town/kith-town/commit/98f6781a181fc0b6d87a847ccd86e80882403553) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `kithCampaigns` no longer says a campaign is handed over while the site still has its old GM, and gives a campaign its Discord channel back if another took it while it was hidden.

## 8.1.0

### Minor Changes

- [#599](https://github.com/kith-town/kith-town/pull/599) [`8e280e1`](https://github.com/kith-town/kith-town/commit/8e280e1a28b54966d71fcb7870353a4f0e9379a1) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `kithtown/ui/translated`: `survivesTranslation()` keeps a React page working while the browser translates it. Without it, the first text React changes can throw `removeChild` or `insertBefore` and take the whole page down.

### Patch Changes

- [#597](https://github.com/kith-town/kith-town/pull/597) [`98c6205`](https://github.com/kith-town/kith-town/commit/98c62053719d2416d904f7f08775c512aa415b19) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `kithtown/bot` uses RANDSUM 10.2 (`@randsum/roller` and `@randsum/discord`), up from 10.1.

## 8.0.0

### Major Changes

- [#587](https://github.com/kith-town/kith-town/pull/587) [`83332ce`](https://github.com/kith-town/kith-town/commit/83332ce4e3e3c49bf85baff4faa6846b767ef44a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Every game site links, changes and checks its Kith.town campaigns by the same steps. A site says how it stores them in a `KeptCampaigns`, and `linkOnKith`, `changeOnKith` and `checkKithCopies` (`kithtown/kith/worker`) do the rest. `accountsOfKith`, `accountForKith`, `personOnCopy` and `kithKnows` say whose account somebody Kith.town names is, and `fromKith` refuses a `KithSite` call that isn't Kith.town's.
  
  | Gone | Instead |
  | --- | --- |
  | `provisionInput`, `adoptInput`, `ProvisionInput`, `AdoptInput`, `ProvisionWords` | `linkAskOf`, then `accountForKith` for its GM |
  | `shownOf`, `ShownInput` | A copy's `shown` |
  | `kithPicks`' list of `held` picks | A function that reads them, called once Kith.town has answered |
  | `KithSite`'s `campaign` and `link` left out | Both: every site keeps copies |
  
  The contract (`kithtown/client/openapi.json`) now has `/site-campaign-gone`, `/site-campaign-changed` and the `characters` call. `fakeKith` links a campaign again by the Kith.town campaign it already has, as Kith.town does.

## 7.2.0

### Minor Changes

- [#591](https://github.com/kith-town/kith-town/pull/591) [`634d564`](https://github.com/kith-town/kith-town/commit/634d5647174650c0a858dfa6f6ff4542488fbfe8) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `LLM_STATEMENT` in `kithtown` is the family's one LLM statement, a heading and two paragraphs for a site's About page.

- [#589](https://github.com/kith-town/kith-town/pull/589) [`a16cc3b`](https://github.com/kith-town/kith-town/commit/a16cc3be89b8d1cf908fc3e933144b7889635e7a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `robotsTxt` in `kithtown/api` writes a site's `/robots.txt`: open to search engines, closed to crawlers that gather text to train AI models, and with the site's own closed addresses, such as sign-in, closed to every crawler.

## 7.1.0

### Minor Changes

- [#588](https://github.com/kith-town/kith-town/pull/588) [`c76afe7`](https://github.com/kith-town/kith-town/commit/c76afe7021ff0f224f625a913f9987e89cb72d10) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The `migrations` gate takes `amended`: the exact text, by git blob id, that a migration on main may change to while production has not run it.

- [#583](https://github.com/kith-town/kith-town/pull/583) [`50572e0`](https://github.com/kith-town/kith-town/commit/50572e035395218c5ba4b80e8533693e21bde1ce) Thanks [@alxjrvs](https://github.com/alxjrvs)! - With `cf`, `deployPreset`'s build writes `/release.json`: the commit the site runs, live with the pages it names.

## 7.0.0

### Major Changes

- [#580](https://github.com/kith-town/kith-town/pull/580) [`2367e8b`](https://github.com/kith-town/kith-town/commit/2367e8b6769b876ae9717a9bec81f7d7c691fbf2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The calls Kith.town stopped making are gone from `KithSite`.
  
  | Gone | Instead |
  | --- | --- |
  | `KithSite`'s `provision`, `adopt` and `linked` | `link` |
  | `KithSite`'s `seat`, `unseat`, `seated`, `shown` and `renamed` | The copy `campaign` takes |
  | `ProvisionCall`, `AdoptCall`, `SeatInput`, `UnseatInput`, `SeatedInput`, `Seated`, `RenamedInput`, `seatedOf`, `renamedOf` | Nothing: they were those calls' own |
  | `KithSite`'s type parameter | Nothing: only those calls used it |
  
  `provisionInput`, `adoptInput` and `shownOf` stay, for the steps a site's `link` and `campaign` take.
  
  Fixed: on `st-campaign-card`, a picked In, Maybe or Out and the players' initials read on any site's colours, light or dark. So does a linked tag on `st-note` when pointed at.

### Minor Changes

- [#581](https://github.com/kith-town/kith-town/pull/581) [`b623d60`](https://github.com/kith-town/kith-town/commit/b623d6093543e1612c37744de5fc61e05131b4de) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-menu native>` runs the menu-button pattern around the site's own trigger and `menuitem` or `menuitemradio` rows, with its panel in the top layer. `<st-menu>` also takes `align` and `offset` and fires `st-toggle`. In the native menus, arrows skip hidden rows and a key held on a row no longer opens the menu again.

## 6.0.1

### Patch Changes

- [#574](https://github.com/kith-town/kith-town/pull/574) [`2e7c4ac`](https://github.com/kith-town/kith-town/commit/2e7c4ac77fdaa5834f36b1871bd78cf709c17394) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `privacyBasics` says that a site with accounts counts weekly totals, which name nobody.

## 6.0.0

### Major Changes

- [#570](https://github.com/kith-town/kith-town/pull/570) [`9d6fcbf`](https://github.com/kith-town/kith-town/commit/9d6fcbf17571ebf326435ff736e6bac0f31d4a7a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The kit is one package, and what no site used is gone.
  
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

### Minor Changes

- [#569](https://github.com/kith-town/kith-town/pull/569) [`06f06e5`](https://github.com/kith-town/kith-town/commit/06f06e5b11b00a673ecdd9931385b7ec97b3e430) Thanks [@alxjrvs](https://github.com/alxjrvs)! - From the December 26 design audits of Kith.town and Duality.town:
  
  - `st-campaign-row`: a concluded campaign says how many sessions it played (`played` in its data, `played-label`) and one on a break shows seats only while it accepts signups.
  - `st-campaign-card`: the badge on a campaign you could join says "Accepting signups".
  - `st-wiki`: five buttons over a page's text write bold, italic, a heading, a list and a link. The fields are Summary and Page. NPCs have an icon of their own. `wikiMark` and `WIKI_MARKS` in core do the same for a site's own form.
  - `st-safety`: "Add as a line" is a plain button, like "Add as a veil".
  - `st-sign-in`: a new password's page without its link offers "Email me a new link".
  - `longDay` writes "December 22, 2026".
  - How to use: a step's `title` is optional, and `stopSignTopic` has none.

Releases up to 5.5.0 are on [GitHub](https://github.com/kith-town/kith-town/releases).
