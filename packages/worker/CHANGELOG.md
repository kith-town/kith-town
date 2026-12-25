# @kithtown/worker

## 5.5.0

### Minor Changes

- [#563](https://github.com/kith-town/kith-town/pull/563) [`46d169f`](https://github.com/kith-town/kith-town/commit/46d169f97f758fa641afa67d53e1e824e16bacba) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A game site can answer `KithSite.characters`: who plays which character on a linked campaign, asked each time Kith.town shows them, so none is copied and none can be out of date. `charactersOf` checks what it is asked. A site with it needs no `syncKithSeat`. Where a site can't say, a seat and a wiki page have `characterAway`, the site's name, and `<st-wiki>` says the character couldn't be loaded.

- [#560](https://github.com/kith-town/kith-town/pull/560) [`6e0afb4`](https://github.com/kith-town/kith-town/commit/6e0afb422de73ed47231a0f4e29abba6e82cd7f4) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The shared text is shorter and plainer: the Kith.town tab, the link dialog, Safety, the stop sign, sign-in and sign-out, the empty and offline states, the account emails and the privacy page's shared sections. A site whose tests look for the old words changes them. `readReleaseNotes` takes `titles: false`, which leaves out the changes from before the first release note, and `words`, which rewords or drops one already merged. A how-to topic's `lede` can be empty.

### Patch Changes

- Updated dependencies [[`46d169f`](https://github.com/kith-town/kith-town/commit/46d169f97f758fa641afa67d53e1e824e16bacba), [`6e0afb4`](https://github.com/kith-town/kith-town/commit/6e0afb422de73ed47231a0f4e29abba6e82cd7f4), [`04b34de`](https://github.com/kith-town/kith-town/commit/04b34de468d5b803a60c8680a633fe75e21298c3)]:
  - @kithtown/client@5.5.0
  - @kithtown/core@5.5.0

## 5.4.0

### Minor Changes

- [#558](https://github.com/kith-town/kith-town/pull/558) [`98ec79e`](https://github.com/kith-town/kith-town/commit/98ec79e58b8037ca6068bd9571a8c659f9f2276c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A page stays styled through a deploy. `kithtown gates carry-assets` (`site.carry` in `deployPreset`) keeps the last release's hashed files in the next one for a day, and `firstLoadHeadScript()` reloads a page whose own stylesheet or script a deploy is still bringing.

### Patch Changes

- Updated dependencies []:
  - @kithtown/client@5.4.0
  - @kithtown/core@5.4.0

## 5.3.0

### Minor Changes

- [#551](https://github.com/kith-town/kith-town/pull/551) [`2d05048`](https://github.com/kith-town/kith-town/commit/2d0504886d8bcb35d407378a6bcc7bf6ba35e3e9) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A campaign's Kith.town wiki on a game site, to read and to write. `<st-wiki>` (`kithtown/kith/ui/wiki`) draws all of it: pages by kind, search, links, GM notes, pictures, history and the editor. Its `door` is `wikiDoor(url)`, which the site's Worker answers with `answerKithWiki` (`kithtown/kith/worker`). `startWikiPage` begins a page from something the site has, like an NPC. The client has the wiki's calls, and `fakeKith` keeps one.
  
  `signOutHere` now also warns of a wiki page that isn't saved yet, and removes it.

### Patch Changes

- Updated dependencies [[`4b8982a`](https://github.com/kith-town/kith-town/commit/4b8982a0fdc1e7e1aa203581c474aba137fb0012), [`26438d8`](https://github.com/kith-town/kith-town/commit/26438d845edd3617766d03df721033b9a48f2866), [`2d05048`](https://github.com/kith-town/kith-town/commit/2d0504886d8bcb35d407378a6bcc7bf6ba35e3e9), [`7f17fbf`](https://github.com/kith-town/kith-town/commit/7f17fbf5590b6af92377f83ab24c7f9641716592)]:
  - @kithtown/client@5.3.0
  - @kithtown/core@5.3.0

## 5.2.0

### Patch Changes

- Updated dependencies [[`da734c7`](https://github.com/kith-town/kith-town/commit/da734c7444ad97cd8759e5ce78d641ae0aac5496), [`d31b9c7`](https://github.com/kith-town/kith-town/commit/d31b9c72838ea5aef4429065618f239e8102b293), [`0864696`](https://github.com/kith-town/kith-town/commit/0864696260a86d8b651ff65aa31170dd997f1362), [`aa94071`](https://github.com/kith-town/kith-town/commit/aa940714e711db63057408c801e2c99f3782314b)]:
  - @kithtown/client@5.2.0
  - @kithtown/core@5.2.0

## 5.1.0

### Minor Changes

- [#539](https://github.com/kith-town/kith-town/pull/539) [`529bcda`](https://github.com/kith-town/kith-town/commit/529bcda1695b68ee4e2e48590597b16109de3518) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-safety>`: a GM edits a line or veil, or makes it the other kind, and puts back one just removed; anybody adds one in a single step, with common ones to start from; and the list is read again every minute, so a change made on Kith.town or a game site shows on the others. New `change` in `SafetyChange`, `changeLine` on the client, and `conduct` and `box` slots for a site's own.

### Patch Changes

- Updated dependencies [[`529bcda`](https://github.com/kith-town/kith-town/commit/529bcda1695b68ee4e2e48590597b16109de3518)]:
  - @kithtown/core@5.1.0
  - @kithtown/client@5.1.0

## 5.0.0

### Major Changes

- [#537](https://github.com/kith-town/kith-town/pull/537) [`d217595`](https://github.com/kith-town/kith-town/commit/d217595a1b898c305551f6dee6fa6aa26f55b9a7) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The feedback desk emails notes instead of filing public GitHub issues.
  
  `feedbackDesk({ repo, userAgent, sources })` is now `feedbackDesk({ to, name, sources })`: `to` is the site's own address (`feedback@…`), which notes also come from unless `from` says otherwise. `desk.sweep(db, token, fetch, now)` is now `desk.sweep(db, env.EMAIL, { now, staging })`, with `EMAIL: bindings.sendEmail({})` on the Worker and the domain onboarded to Cloudflare Email Sending. `issueFor` is now `mailFor`, and a sweep's `filed` is `sent`. The table is unchanged. Drop the `GITHUB_FEEDBACK_TOKEN` secret.

### Patch Changes

- Updated dependencies [[`d217595`](https://github.com/kith-town/kith-town/commit/d217595a1b898c305551f6dee6fa6aa26f55b9a7)]:
  - @kithtown/client@5.0.0
  - @kithtown/core@5.0.0

## 4.1.0

### Minor Changes

- [#535](https://github.com/kith-town/kith-town/pull/535) [`715f0ba`](https://github.com/kith-town/kith-town/commit/715f0badb297d169a041db860365bdf17f35276f) Thanks [@alxjrvs](https://github.com/alxjrvs)! - An account made with Discord or Google can add an email and password. `createAuth` answers `email/add/` (signed in just now: emails a link) and `password/add/` (the link's address and the chosen password), and `<st-sign-in view="add-password">` is the page the link opens (`password.pages.add`, by default `/add-password/`). A site's account page now says that Discord, Google and an email and password are linked on Kith.town.

### Patch Changes

- Updated dependencies [[`2f1e5e6`](https://github.com/kith-town/kith-town/commit/2f1e5e6d145467a08a72f17a63499a9939235bd0), [`5187e08`](https://github.com/kith-town/kith-town/commit/5187e0838351132ab510e50a420cd74ad2665cb9), [`7d68c49`](https://github.com/kith-town/kith-town/commit/7d68c4904b5b4efe31c7375f2ad911aec4f8b0b0), [`52ab9fb`](https://github.com/kith-town/kith-town/commit/52ab9fb07c0ba714895f79b3cdc0da449728b95a), [`9e39a19`](https://github.com/kith-town/kith-town/commit/9e39a19c94bf686a3476d7f31391e50f1dc90086), [`715f0ba`](https://github.com/kith-town/kith-town/commit/715f0badb297d169a041db860365bdf17f35276f), [`cd78eda`](https://github.com/kith-town/kith-town/commit/cd78eda1c3458a330e9995aac27e42c3205df991), [`cd78eda`](https://github.com/kith-town/kith-town/commit/cd78eda1c3458a330e9995aac27e42c3205df991)]:
  - @kithtown/client@4.1.0
  - @kithtown/core@4.1.0

## 4.0.0

### Major Changes

- [#505](https://github.com/kith-town/kith-town/pull/505) [`4431d00`](https://github.com/kith-town/kith-town/commit/4431d003bab5d6456e8fff62627dfbb483e4405b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The kit exports only what a site uses. A site that typechecks on this version needs no other change. Gone, because no site imported them:
  
  | Gone | Instead |
  | --- | --- |
  | `kithtown/ui/vue/…`, `kithtown/kith/ui/vue/…` and the `vue` peer | The elements themselves, or the React and Astro wrappers |
  | `ui/live`, `ui/stat-block`, `ui/entity-card`, `ui/sheet-columns`, `ui/stat-row`, `ui/stack`, `ui/cluster` | The site's own markup |
  | `ui/radio-group`, and `<st-radio>` without `native` | `<st-segmented>`, or `<st-radio native>` round the site's own input |
  | `ui/lantern` | `ui/themes/lantern.css` |
  | `astro/head` (`<Head>`), `headTags`, `renderHead`, `headScripts`, `jsonLdScript` | The layout's own tags; `astro/head-tags` keeps `breadcrumbList`, `speculationRules`, `speculationRulesScript` and `componentEmbedScript` |
  | `linkPreviews`, `changelogFeed` | `previews: { list, render: previewRenderer(template) }`; the site's own feed |
  | `worker/activity…` and sign-in's `activity` option | Nothing: Discord Activities are off on every site |
  | `worker/errors/check` | The `observability` and `workers` gates, which now hold it: `@kithtown/gates` no longer installs `@kithtown/worker` |
  | `planImport`, `readMessage`, `countView`, `countEvent` and the cookie helpers in `worker` | The site's own |
  | The prose verifier in `rules/fidelity` (`verifyProse`, `loadLibrary`, `collectProse`, `lockFromResults`…) | The site's own checker; `runLockGate` stays |
  | The library behind `kithtown-rules` (`extractAll`, `buildManifest`, `findHits`…) | The command, unchanged; `runFind`, `findExtractDir` and `LAYER_DIR` stay |
  | Editions and errata readers, the game registry, packed link codes, the pack model, `validateCollections` and `slugify` in `core` | The site's own |
  | `readInfo`, `infoResponse`, `datasetManifest` in `api` | `datasetManifestWith` |
  | `bundleBudget`, `timingBudget` in `gates/playwright` | `bundleTotals` against the site's limits |
  | The rest of `@randsum/discord` through `kithtown/bot` (`gameCommand`, `rollContainer`, `registerCommands`…), `sampleReply`, `rollDie`, `familyCredit` | `botFooter` for the credit; ask for one again when a bot needs it |
  
  Other helpers and types that only the kit itself used are no longer exported either.

### Minor Changes

- [#506](https://github.com/kith-town/kith-town/pull/506) [`4bd4913`](https://github.com/kith-town/kith-town/commit/4bd49135944dfd4135adb3b43aae06545fe80f5f) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A game site can keep a copy of a campaign linked to Kith.town instead of its own: Kith.town sends the whole campaign (name, GM, players, invite, channel) with a number that rises with each change, and the site takes a copy only when its number is higher.
  
  - `KithSite` has two more calls, both optional for now: `campaign(copy)` and `link(ask)`, read with `campaignCopyOf` and `linkAskOf`. A site that has them is no longer called with `seat`, `unseat`, `shown` or `renamed` for the campaigns it links.
  - `askKithChange` asks Kith.town for a change (join, leave, remove, rename, hand over, new invite, delete), and answers the new copy or why not, in words. `newestCopy` reads the current one, for a nightly check.
  - `siteCampaign` takes `site`, what your site has of the campaign, and then answers its first copy. `KithClient` has `campaignCopy` and `changeCampaign`.
  - The contract (`openapi.json`) now has the calls between Kith.town and a game site, Kith.town's own as `webhooks`.
  - `fakeKith` answers all of it.
  - A copy's `channel` is Kith.town's own. A channel picked on your site, such as the one for dice rolls, stays as it is.

- [#516](https://github.com/kith-town/kith-town/pull/516) [`ee1123b`](https://github.com/kith-town/kith-town/commit/ee1123b488d309408b78a9360b110a86bf40b102) Thanks [@alxjrvs](https://github.com/alxjrvs)! - More of what every site's campaign pages share is in the kit, so a site writes only its own words and calls.
  
  - `<st-split>` is the split view for any page: the name, tabs and buttons across the top, a side half that stays in view, and the page beside it. `more` ends the side half and comes after the page on a phone, and `side-waits` holds the side's room while it is read. A page that is not a campaign's uses it in place of `<st-campaign halves>`.
  - `<st-kith-tab>` is what a Kith.town tab holds, for a GM and players alike, with the GM's "Show this tab to players" switch. `KithSideReader` (`kithtown/kith/ui/side`) decides when to ask again and what an answer may replace.
  - `<st-campaign-people>` lists who runs a campaign and who is in it, for its side and its invite page.
  - `<st-first-steps>` is a short list of what to do first. Steps tick off, and the list goes away once they are all done.
  - `<st-edit-name>` is a name with a pencil: Enter saves, Escape leaves it as it was.
  - `kithPicks`, `kithCampaignName` and `pickOnKith` (`kithtown/kith/worker`) are the steps of starting a campaign with Kith.town, with one set of refusals (`KithStartRefusal`).

### Patch Changes

- [#501](https://github.com/kith-town/kith-town/pull/501) [`6f29d69`](https://github.com/kith-town/kith-town/commit/6f29d6946732120f22c6a14cbd49aa51a1884af8) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A script that fails to load while the browser is offline no longer reloads the page (`installChunkRecovery`). The import rejects, and the page stays open. Errors from a wallet's injected `window.ethereum` are dropped on every site, so a site need not list them itself.
  
  The bot's dice come from `@randsum/roller` 6.1 and `@randsum/discord` 0.4, so a site on roller 6 no longer installs two of them.
- Updated dependencies [[`4bd4913`](https://github.com/kith-town/kith-town/commit/4bd49135944dfd4135adb3b43aae06545fe80f5f), [`7d3f3e0`](https://github.com/kith-town/kith-town/commit/7d3f3e09f02c30d424a595f9da3baa346d9bc5d1), [`4431d00`](https://github.com/kith-town/kith-town/commit/4431d003bab5d6456e8fff62627dfbb483e4405b), [`664990e`](https://github.com/kith-town/kith-town/commit/664990e866fe5e36ae1b91b30a1873c666c0f167), [`be16a63`](https://github.com/kith-town/kith-town/commit/be16a6325f864ee3bd2f82d589fc214f4e80d7ba), [`de816f8`](https://github.com/kith-town/kith-town/commit/de816f8d2c8f453c2559933b8b2759a03bd418ee), [`de1d5c3`](https://github.com/kith-town/kith-town/commit/de1d5c323ee320af318c5e29db4a338f8e6eaaa0)]:
  - @kithtown/client@4.0.0
  - @kithtown/core@4.0.0

## 3.14.0

### Minor Changes

- [#490](https://github.com/kith-town/kith-town/pull/490) [`db48531`](https://github.com/kith-town/kith-town/commit/db485313f306e2b497160dc04feef653323d84f4) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Signing out of a game site leaves the central site signed in, and nobody is walked back in on it: after a sign-out, a link from the central site lands signed out, and the Sign in button opens the site's own sign-in page (`ownSignIn`) to choose an account. "Continue with Discord" and "with Google" there now ask the provider who, even with a session open on the central site.

### Patch Changes

- Updated dependencies [[`6737632`](https://github.com/kith-town/kith-town/commit/6737632e31493b0bd12ac0655cd41de33b51335a)]:
  - @kithtown/client@3.14.0
  - @kithtown/core@3.14.0

## 3.13.0

### Minor Changes

- [#477](https://github.com/kith-town/kith-town/pull/477) [`94e2906`](https://github.com/kith-town/kith-town/commit/94e2906b6d06d72bac6ba3719cd213cdb67f1539) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Nobody is sent to a central site that is down. With `handOff.health` (`/healthz`), a "Sign in" button asks the trusted site first and, while it is away, keeps the visitor on your own page with `awayMark`. `readManagedTable` logs an error when Kith.town can't be asked, so it is counted.

- [#467](https://github.com/kith-town/kith-town/pull/467) [`3239b8f`](https://github.com/kith-town/kith-town/commit/3239b8f1158741a22a78f040db2dd717c39857e5) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A game site reads a person from Kith.town by `accountId`, `discordId` and `attachedDiscord` alone: `KithPersonInput` no longer has `aliases`, which Kith.town stopped sending. `ProvisionInput.aliases` and `AdoptInput.aliases`, their other names once read, stay.

### Patch Changes

- Updated dependencies [[`4369275`](https://github.com/kith-town/kith-town/commit/436927575aa254a82f11a2505ced9d3d243765b2), [`4e2c6ff`](https://github.com/kith-town/kith-town/commit/4e2c6ff80e9f084fea2c68c7ef4417e2d5378454), [`f1eecc3`](https://github.com/kith-town/kith-town/commit/f1eecc306baa6bec95b2af1deadf2be5e5dd2266), [`94e2906`](https://github.com/kith-town/kith-town/commit/94e2906b6d06d72bac6ba3719cd213cdb67f1539), [`0e66314`](https://github.com/kith-town/kith-town/commit/0e66314e1c06c63cc3dfd3874b633952bb01d5ba), [`006e1ba`](https://github.com/kith-town/kith-town/commit/006e1ba8998099639a35cc85861c8240109c0bbd), [`6132995`](https://github.com/kith-town/kith-town/commit/6132995e37b8670a631350db1aa26e5e193bc5e4), [`916dae4`](https://github.com/kith-town/kith-town/commit/916dae4fc911755fc3ed559be70e2811ee5219bd), [`10d6aec`](https://github.com/kith-town/kith-town/commit/10d6aec80b2f7a8952adde836e16954e0a753f3c), [`09f6eff`](https://github.com/kith-town/kith-town/commit/09f6efff5fdbc22c5ad8add70da194050183e800)]:
  - @kithtown/client@3.13.0
  - @kithtown/core@3.13.0

## 3.12.0

### Minor Changes

- [#466](https://github.com/kith-town/kith-town/pull/466) [`82ca6ac`](https://github.com/kith-town/kith-town/commit/82ca6acdaeef04a016f856a846bc34fa3ddb33e9) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-safety` is a campaign's Safety tab on a game site: what the stop sign does, its lines and veils, its codes of conduct and a suggestion box. `kithSafety` and `safetyChangeOf` (`kith/worker`) are the site's way to Kith.town for it, and `KithClient` has `lines`, `addLine`, `removeLine`, `conduct` and `suggest`.

### Patch Changes

- Updated dependencies [[`bad5817`](https://github.com/kith-town/kith-town/commit/bad5817ec74ccc35eddf3d52be714d5cd4f66be3), [`a1f564e`](https://github.com/kith-town/kith-town/commit/a1f564e77967358f00fe01772ddb7c192150b520), [`128632a`](https://github.com/kith-town/kith-town/commit/128632a24c0f997ce00a742afd488c858d7fa5f9), [`ee37b32`](https://github.com/kith-town/kith-town/commit/ee37b328fac0bffd87c3b6c2e42ea64daab66f5a), [`82ca6ac`](https://github.com/kith-town/kith-town/commit/82ca6acdaeef04a016f856a846bc34fa3ddb33e9)]:
  - @kithtown/client@3.12.0
  - @kithtown/core@3.12.0

## 3.10.0

### Minor Changes

- [#447](https://github.com/kith-town/kith-town/pull/447) [`c02fc7c`](https://github.com/kith-town/kith-town/commit/c02fc7cca100a1eb74d450720c4ca0e348331df3) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A Discord attached to a Kith.town account opens that account's characters on a game site too.
  
  - A site's own Discord sign-in (its Activity) asks the central site, over `HandOffConfig.relay`, whose attached Discord it is, and opens the account Sign in with Kith.town does. While the central site can't say, a Discord with no account of its own on the site can't sign in and is asked to try again, rather than given a second account. The account it opens has no Discord of its own, so `adminIds` does not make it an admin.
  - Two people merged at the central site keep the account each had: their Discord goes on opening the one it had first, there and on the sites.
  - An account made ahead (`claimWaiting`) for a player who already has one here is reported, not claimed.
  - New `accountIdOfAttached` (`kithtown/worker/auth`): the account here of a Discord attached at the central site, for a site's bot, which knows a player by Discord alone.
  - "Continue with Discord" still reaches an account that Discord has of its own on the site.
  - `HandOffConfig.usernameOf` is asked for an attached Discord too, so a `claimWaiting` site sends the player to Discord only where something waits under that username.

- [#451](https://github.com/kith-town/kith-town/pull/451) [`1670bed`](https://github.com/kith-town/kith-town/commit/1670bed01f38b081e35c479fa336d5cd943523c9) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A player's character reaches Kith.town before their campaign starts there: `syncKithSeat` now finds the seat of somebody signed up to a campaign still being set up, with its sheet. `syncKithSeat(…, null)` takes the site's own character off the seat of a player who plays none any more, and leaves one from elsewhere. A roster's `Seat` says on the player's own, as `characterSite`, which game site the character is from, and leaves out `sheetUrl` wherever it leaves out the person.

- [#449](https://github.com/kith-town/kith-town/pull/449) [`9933910`](https://github.com/kith-town/kith-town/commit/9933910fefb48b67870fa91c40c42fd034e1b126) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `deployPreset({ cf: true })` builds, migrates and deploys a site and its bot with Cloudflare's `cf` from `cloudflare.config.ts`, and the `observability` gate reads that file as well as `wrangler.jsonc`.

### Patch Changes

- Updated dependencies [[`1670bed`](https://github.com/kith-town/kith-town/commit/1670bed01f38b081e35c479fa336d5cd943523c9), [`dc3481d`](https://github.com/kith-town/kith-town/commit/dc3481d5bbbbc86d9abadc8f62849e8896f8f7a5), [`1baf912`](https://github.com/kith-town/kith-town/commit/1baf9126d1567cbac5dc3a92f7eecd4105ada145), [`67013d6`](https://github.com/kith-town/kith-town/commit/67013d6c89a89ce3e3af84b98d617d4a143d27f8)]:
  - @kithtown/client@3.10.0
  - @kithtown/core@3.10.0

## 3.9.0

### Patch Changes

- Updated dependencies [[`b7a0b4a`](https://github.com/kith-town/kith-town/commit/b7a0b4ab90e1b60c193f2bc103fe35515961ff3a), [`1dc0baa`](https://github.com/kith-town/kith-town/commit/1dc0baaee309f23a24b3c5d01ae8766c86b0dd40)]:
  - @kithtown/client@3.9.0
  - @kithtown/core@3.9.0

## 3.8.0

### Minor Changes

- [#427](https://github.com/kith-town/kith-town/pull/427) [`9da02c4`](https://github.com/kith-town/kith-town/commit/9da02c44a5a407635074740f0dbc2a06e9e6131c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A seat given up, or taken away, is given up everywhere. `KithSite` has a new call, `unseat`: Kith.town sends it when a player leaves the linked campaign there or whoever runs it takes them off, with `leftAt`, when that was: a seat they took on the site since then stands. `SeatInput` has `invitedAt`, when the person, or whoever runs the campaign, chose the seat, so a site can keep somebody who left it since from being seated again, or by a campaign that only started. The client's `leave(campaignId)` gives a seat up through a site's gateway, and `leave(campaignId, { removed: true })` says the site's GM took them off. `seat(campaignId, { invited })` can now say whether the player followed your invite just now (`true`) or only their page opened (`false`): somebody who has left the campaign on Kith.town is refused on the second, not seated again. For a site that says neither, Kith.town goes by whether the site still had them when they left; one without `unseat` keeps them until it has it.

### Patch Changes

- Updated dependencies [[`9da02c4`](https://github.com/kith-town/kith-town/commit/9da02c44a5a407635074740f0dbc2a06e9e6131c), [`817cdbc`](https://github.com/kith-town/kith-town/commit/817cdbc06e1dc34a066e43322e378dddcd0e26ef)]:
  - @kithtown/client@3.8.0
  - @kithtown/core@3.8.0

## 3.7.0

### Minor Changes

- [#438](https://github.com/kith-town/kith-town/pull/438) [`4037182`](https://github.com/kith-town/kith-town/commit/403718202e7f9c0040661e0a87a407ebefaa9427) Thanks [@alxjrvs](https://github.com/alxjrvs)! - One stop sign for every site, kept by Kith.town. `<st-stop-sign>` is the red round button floating at the lower left of a campaign's pages (`games` where a page is about more than one; `--st-stop-sign-lift` raises it over a bar at the foot), and `<st-stop-notice>` is the pause while it is up, with who pressed it shown to the GM alone, when they ask. `client.stop(slug, id?)` now reaches Kith.town, which refused every press sent through a site's gateway; `client.stopSign(slug)` reads the sign and `client.resume(slug, ids?)` takes it down. `kithtown/kith/worker` gains the rules a site's room keeps its copy by (`pressStop`, `liftStop`, `stopSeen`, `hearKithStop`), `tellStop`, `resumeKithStop`, and `KithSite.linked` and `KithSite.stopped`, which Kith.town calls whenever a campaign's sign goes up or comes down. `kithtown/bot/stop-sign` adds `stopResumedContent`.

### Patch Changes

- [#421](https://github.com/kith-town/kith-town/pull/421) [`364b366`](https://github.com/kith-town/kith-town/commit/364b3663b821b37a8394d8cbc87b5ab83f46cd0e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `RosterMembers` lists who has signed up to a campaign still forming (`signups`) and which GM is asked when a player can’t make it (`asks`), and a campaign's maker is its GM. An agenda entry carries its campaign's name, how many people are out (`quorum.saidOut`) and whether you are a ghost there; a session's roster marks its ghosts; and an invite's preview says what it plays, when, how many seats are left and what joining would do.
- Updated dependencies [[`6b000ef`](https://github.com/kith-town/kith-town/commit/6b000ef54fb0b5e817a8e204edc6849f5471ea53), [`4037182`](https://github.com/kith-town/kith-town/commit/403718202e7f9c0040661e0a87a407ebefaa9427), [`364b366`](https://github.com/kith-town/kith-town/commit/364b3663b821b37a8394d8cbc87b5ab83f46cd0e), [`7dc266c`](https://github.com/kith-town/kith-town/commit/7dc266cb0ad6e56fa6eb56c9de259a3b934e658c), [`08d983d`](https://github.com/kith-town/kith-town/commit/08d983dbdefcf784ec1716f184df3b8ff11c014c)]:
  - @kithtown/core@3.7.0
  - @kithtown/client@3.7.0

## 3.6.0

### Minor Changes

- [#414](https://github.com/kith-town/kith-town/pull/414) [`147c0bc`](https://github.com/kith-town/kith-town/commit/147c0bc10b9b4ad2f51f37e5d74a15142f606d16) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A campaign's name and GM live on Kith.town. `siteCampaignChanged` on the client sends a rename or a hand-over made on a game site, before the site changes its own copy. A `KithSite` entrypoint has one more call to answer, `renamed`: a campaign it is linked to has a new name (`renamedOf` checks what is sent). Its `seated` answers `several` when more than one game there is linked to the campaign.

### Patch Changes

- Updated dependencies [[`147c0bc`](https://github.com/kith-town/kith-town/commit/147c0bc10b9b4ad2f51f37e5d74a15142f606d16), [`ef9d9f2`](https://github.com/kith-town/kith-town/commit/ef9d9f2af4420f012613c200192ef83e60a46d94), [`e2aa3b1`](https://github.com/kith-town/kith-town/commit/e2aa3b101485cf042f8bb89f604bd9ad0b39fae0)]:
  - @kithtown/client@3.6.0
  - @kithtown/core@3.6.0

## 3.5.0

### Patch Changes

- Updated dependencies [[`6c6e9fa`](https://github.com/kith-town/kith-town/commit/6c6e9faae1ac1667e6880380fe74c5e17e07c6b5), [`548ec55`](https://github.com/kith-town/kith-town/commit/548ec55abf05f86e2da9f57dc4e09010e2ff0d58)]:
  - @kithtown/core@3.5.0
  - @kithtown/client@3.5.0

## 3.4.0

### Minor Changes

- [#406](https://github.com/kith-town/kith-town/pull/406) [`6d42ea9`](https://github.com/kith-town/kith-town/commit/6d42ea9eb99a2148fcd6901fb132226f5bf46351) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The Kith.town section on a game site says how the next session really stands: "On now", locked in, on hold, or called off, that silence counts as In where it does, and why there is nothing to show (`waiting`). `managedTable` never offers a called-off session as the next one, sends the campaign's GM (its new `gm`) to the page where they schedule, and reads Kith.town once instead of twice; `readManagedTable` and `readKithTable` also say whether Kith.town refused or is away. The read is now `GET /campaigns/{id}/table`: a site that watched for a 404 on `/campaigns/{id}` to learn that somebody has no seat asks `readKithTable` for `'refused'` instead.

- [#400](https://github.com/kith-town/kith-town/pull/400) [`b8554b0`](https://github.com/kith-town/kith-town/commit/b8554b02980c81463198b41944f988ce6fff993d) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A game site's `KithSite` entrypoint has one more call to answer, `shown`: Kith.town says a campaign it is linked to is hidden with its GM's switched off account, or shown again (`shownOf` checks what is sent). `siteCampaignGone` on the client tells Kith.town that a site's campaign was deleted, so the one that stood for it goes too, or its GM is asked.

- [#403](https://github.com/kith-town/kith-town/pull/403) [`1f563f0`](https://github.com/kith-town/kith-town/commit/1f563f0ca86cdf1db1865d104a1bb8671ccbb223) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kith.town names people to a site by one permanent id.
  
  - `KithPersonInput` (and so `seat`, `seated`, `account`, `adopt` and the new `ProvisionCall`) carries `accountId`, the person's Kith.town account, with `discordId` for the Discord they signed up with and `attachedDiscord` for one attached since. `kithNames`, `provisionInput`, `adoptInput` and `seatedOf` read it, beside the `discordId` and `aliases` sent until every site does. Nothing to change in a site that reads its calls with them.

- [#398](https://github.com/kith-town/kith-town/pull/398) [`3f59a8c`](https://github.com/kith-town/kith-town/commit/3f59a8c16e0fa1cdcacd2e2d2c364becd7790f6e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Signing in and out across sites.
  
  - `kithSignOutHref(site, to)` (`kithtown/kith/core`): where a site that signs in through Kith.town sends the browser after signing a player out, so the Kith.town session its Discord or Google sign-in opened ends too. Go there with `location.assign` once `signOutHere` answers `signed-out`.
  - The emailed confirm and reset links carry the page the visitor was on, so an invite survives making an account.
  - `HandOffConfig.siteNames`: an email a sibling asked for names that sibling first.
  - `HandOffConfig.usernameOf`: a `claimWaiting` site hands over what was made ahead for a player on their first visit, without a second Discord sign-in.
  - "Continue with Discord" and "Continue with Google" work even where an unconfirmed sign-up is still open on the central site.

### Patch Changes

- [#405](https://github.com/kith-town/kith-town/pull/405) [`7742f90`](https://github.com/kith-town/kith-town/commit/7742f90a7b088177ead9493398ce4a6c32025a64) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Sign-in says what happened when something goes wrong. A sign-in button whose hand-back breaks is marked failed (`failedMark`) even where the site has its own sign-in page. A reset that landed but could not sign in says the password is changed. Discord, Google, the relay and the form's own request have time limits. A sign-up whose email cannot be sent says so, within the relay's limit, and can be tried again; an account confirmed meanwhile is kept. An email slow to send is never sent twice: it counts as on its way and goes on past the answer. A relayed sign-in, sign-up or reset finishes even when the site stops waiting (`relay`'s `ctx`). Twenty sign-ups an hour from one address, up from five. A session that cannot be renewed still signs in. The feedback sweep reports why GitHub refuses, and any note it deletes unfiled.
- Updated dependencies [[`6d42ea9`](https://github.com/kith-town/kith-town/commit/6d42ea9eb99a2148fcd6901fb132226f5bf46351), [`7742f90`](https://github.com/kith-town/kith-town/commit/7742f90a7b088177ead9493398ce4a6c32025a64), [`b8554b0`](https://github.com/kith-town/kith-town/commit/b8554b02980c81463198b41944f988ce6fff993d), [`4ecc69a`](https://github.com/kith-town/kith-town/commit/4ecc69a0dde36bc6649f997ecb30208a9dedf9e6), [`3d3ffad`](https://github.com/kith-town/kith-town/commit/3d3ffade194e223473b37ec8f6eb9274a0459724), [`3f59a8c`](https://github.com/kith-town/kith-town/commit/3f59a8c16e0fa1cdcacd2e2d2c364becd7790f6e)]:
  - @kithtown/client@3.4.0
  - @kithtown/core@3.4.0

## 3.3.0

### Patch Changes

- [#399](https://github.com/kith-town/kith-town/pull/399) [`8f1f448`](https://github.com/kith-town/kith-town/commit/8f1f44891925d77d45c2f63420ae289ead0c74df) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `longDay` in core writes a day one way on every site ("22 December 2026"). The sign-in form, the campaign layout and the sheet fill their column. The "Run on Kith.town" link reads in the words' own colour. Curly apostrophes, and "campaign" for "table", in the words people read.
- Updated dependencies [[`f6998b0`](https://github.com/kith-town/kith-town/commit/f6998b0161a8eb217f8992b5ee237b7327bdc7e5), [`8f1f448`](https://github.com/kith-town/kith-town/commit/8f1f44891925d77d45c2f63420ae289ead0c74df)]:
  - @kithtown/client@3.3.0
  - @kithtown/core@3.3.0

## 3.2.0

### Minor Changes

- [#391](https://github.com/kith-town/kith-town/pull/391) [`b6d096d`](https://github.com/kith-town/kith-town/commit/b6d096de79bc928a15d2bbfa013de98df54a8248) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A seat on Kith.town holds a character's name and the link to its sheet, and no longer a description: `Seat.description` is gone, and saving a character takes only `name` and `sheetUrl`.

- [#390](https://github.com/kith-town/kith-town/pull/390) [`69878a6`](https://github.com/kith-town/kith-town/commit/69878a6b47deb2c114b9588b368370a653875ca6) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `forgetKithCharacters` in `kithtown/kith/worker`: before a site deletes an account, that person's characters from the site go from their Kith.town seats too. Their seats stay, and so do characters from another site.

### Patch Changes

- Updated dependencies [[`b6d096d`](https://github.com/kith-town/kith-town/commit/b6d096de79bc928a15d2bbfa013de98df54a8248), [`69878a6`](https://github.com/kith-town/kith-town/commit/69878a6b47deb2c114b9588b368370a653875ca6)]:
  - @kithtown/client@3.2.0
  - @kithtown/core@3.2.0

## 3.1.0

### Minor Changes

- [#386](https://github.com/kith-town/kith-town/pull/386) [`b514547`](https://github.com/kith-town/kith-town/commit/b5145473295f1bd4f1dab9fb4bdbe93e4e626687) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A new password changes only the password. Resetting or changing it still signs out every browser, but Google and Discord attached to the account stay attached and still sign in to it; before, both came off and had to be attached again. One exception: a reset on an account whose address was never confirmed takes them off, since a stranger who signed up with that address may have attached them. The `taken-off` outcome is gone, so `password.pages.signIn` and `<st-sign-in cookie-prefix>` are no longer read (both are still accepted).

### Patch Changes

- Updated dependencies [[`004a4cc`](https://github.com/kith-town/kith-town/commit/004a4cc0d5e78d7375fe038f43675689950fa77b), [`b514547`](https://github.com/kith-town/kith-town/commit/b5145473295f1bd4f1dab9fb4bdbe93e4e626687)]:
  - @kithtown/client@3.1.0
  - @kithtown/core@3.1.0

## 3.0.0

### Major Changes

- [#378](https://github.com/kith-town/kith-town/pull/378) [`d212d31`](https://github.com/kith-town/kith-town/commit/d212d31742ebbe9b258aa72dd1d4e9bcbd217885) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kith.town's own pieces are one opt-in area, `kithtown/kith/…`, so a site built on the kit never takes them in by default. What moved:
  
  | Was | Is |
  | --- | --- |
  | `kithtown/ui/campaign`, `campaign-card`, `managed-by`, `sign-in` (and under `react/`, `vue/`, `astro/`) | `kithtown/kith/ui/…` |
  | `kithtown/ui/sign-in.css` | `kithtown/kith/ui/sign-in.css` |
  | `kithtown/worker/kith` | `kithtown/kith/worker` |
  | `kithtown/worker/rooms`, `kithtown/worker/packs` | `kithtown/kith/worker/rooms`, `kithtown/kith/worker/packs` |
  | `kithAccountSettings`, `KITH_ACCOUNT_URL`, `KITH_PRIVACY_URL` from `kithtown` or `kithtown/core/privacy` | `kithtown/kith/core` |
  | `privacyBasics({ signIn: 'kith' })` | `privacyBasics({ signIn: KITH_ACCOUNT })`, `KITH_ACCOUNT` from `kithtown/kith/core` |
  | `kithtown/astro/Head.astro` | `kithtown/astro/head` |
  | `headTags`, `renderHead`, `componentEmbedScript` and the rest from `kithtown/astro/head` | `kithtown/astro/head-tags` |
  
  In a single package the area is its `kith` subpaths: `@kithtown/ui/kith/campaign`, `@kithtown/worker/kith/rooms`, `@kithtown/core/kith`. `@kithtown/ui/ssr` and `@kithtown/ui/svelte` no longer know Kith.town's elements; `@kithtown/ui/kith/ssr` and `@kithtown/ui/kith/svelte` do.
  
  Dropped, because no site used them: `rules/web`, and from `ui` `clock`, `feed`, `track`, `seat`, `grid`, `campaign-head`, `pack-editor`, `licence-tick`, `report-queue`, `managed-panel`, `visibility` and `offline-banner`.
  
  `accountSettings(site, account)` gives the settings words for a site that signs in through any central account.

### Patch Changes

- [#380](https://github.com/kith-town/kith-town/pull/380) [`8abd463`](https://github.com/kith-town/kith-town/commit/8abd4630608afb70cda31e9e973ad9c0c1ff2e62) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `ABANDONED_VIEW_TRANSITIONS` drops the browser's newer wording too: `Skipped view transition due to viewport resize`.
- Updated dependencies [[`206e530`](https://github.com/kith-town/kith-town/commit/206e5308203792971c9e190fa311cd7e67c4fce3), [`d212d31`](https://github.com/kith-town/kith-town/commit/d212d31742ebbe9b258aa72dd1d4e9bcbd217885)]:
  - @kithtown/client@3.0.0
  - @kithtown/core@3.0.0

## 2.28.0

### Patch Changes

- [#365](https://github.com/kith-town/kith-town/pull/365) [`2791067`](https://github.com/kith-town/kith-town/commit/279106771516be4902b2941b2ab0ed02fd7d33d1) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kit hygiene. `@kithtown/ui/lantern` and `@kithtown/ui/themes/lantern.css` ship Lantern, Kith.town's theme, dark and light, from one source; the Kith section's inner surface now uses Lantern's sunken (`#100a07`). The React, Vue, Astro and Svelte wrappers are written from `elements.json`: every wrapper now takes each prop with `| undefined`, Vue's checkbox, radio and radio group take `aria-label`, Astro's account menu and sign-in take the props they were missing, and Astro's types match the elements' (`Space`, now exported from box, stack, cluster and grid). `@kithtown/bot` re-exports `@randsum/discord` by name instead of `export *`, so a RANDSUM release changes the kit only through a kit change. The worker's sign-in is split into parts, with no change to its API.
- Updated dependencies [[`35c163f`](https://github.com/kith-town/kith-town/commit/35c163f70e7e27ebde95e13eccf86bb23705852c)]:
  - @kithtown/core@2.28.0
  - @kithtown/client@2.28.0

## 2.27.0

### Minor Changes

- [#347](https://github.com/kith-town/kith-town/pull/347) [`323d778`](https://github.com/kith-town/kith-town/commit/323d778b298a92b3c1a700a6fad4e8bd2282c0bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `kithtown/worker/kith` holds the one `KithSite` contract: the interface Kith's service binding calls and each game site's `KithSite` entrypoint implements (`provision`, `adopt`, `seat`, `seated`, `account`), with its inputs and answers (`SeatInput`, `SeatedInput`, `KithPersonInput`, `Seated`, `SiteAccount`, `AdoptCall`). `seatedOf(raw)` checks what `seat` and `seated` are given, and `kithNamesHere(sql, names)` drops the `account:<id>` names that are a site's own accounts, as each site did by hand.

### Patch Changes

- [#347](https://github.com/kith-town/kith-town/pull/347) [`323d778`](https://github.com/kith-town/kith-town/commit/323d778b298a92b3c1a700a6fad4e8bd2282c0bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - docs: the framework is the Kith Framework; Kith.town is the site, the campaign hub at kith.town. Package descriptions, READMEs and a new site's README and AGENTS.md say so. Changelogs drop the empty entries every fixed-group release left behind.
- Updated dependencies [[`323d778`](https://github.com/kith-town/kith-town/commit/323d778b298a92b3c1a700a6fad4e8bd2282c0bb)]:
  - @kithtown/core@2.27.0
  - @kithtown/client@2.27.0

## 2.26.0

### Minor Changes

- [#336](https://github.com/kith-town/kith-town/pull/336) [`5386fea`](https://github.com/kith-town/kith-town/commit/5386fea1605d2e729d70aede9004e217c8ee79d1) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Sign in on each game site's own page: `handOff.relay` on a site that takes hand-offs answers its own `/auth/relay/` routes by relaying email sign-in, sign-up, forgot and reset to the central site's new `Auth.relay` over a service binding, and signs the visitor in with a pass bound to its own challenge. `handOff.ownSignIn` makes a "Sign in" button sign in at once when the visitor is signed in on the central site, and otherwise land on the site's own sign-in page. `sign-in=discord|google` goes straight through the central site's provider and back. `<st-sign-in>` gains `account` (whose account it is), joins provider links that already carry a query with `&`, shows a relayed sign-up's 202 message, and sends an emailed confirm link's token with a sign-in. `<st-account-menu>` gains `sign-up-href` for a "Create account" link beside "Sign in".

### Patch Changes

- [#334](https://github.com/kith-town/kith-town/pull/334) [`2734e65`](https://github.com/kith-town/kith-town/commit/2734e652da699a2c0a1b0132078fedc26311aced) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `provisionInput` keeps a Discord avatar under any of the person's names that is a Discord id, so somebody without Discord at first keeps the avatar of a Discord they attached since.
- Updated dependencies []:
  - @kithtown/client@2.26.0
  - @kithtown/core@2.26.0

## 2.25.0

### Minor Changes

- [#326](https://github.com/kith-town/kith-town/pull/326) [`2bbab9b`](https://github.com/kith-town/kith-town/commit/2bbab9b8fe99240eb1d5f017d29d8b0d900c0b60) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A person without Discord can be one and the same on Kith and its sites. With the new `handOff.centralNames`, a site names an account tied to a Kith account with no Discord `account:<Kith account id>` to the rooms, as Kith does (`personOfAccount`), and such a tie never moves; unset, nothing changes. Turning it on renames accounts already tied that way, so a site checks none has saved anything first. `kithtown/worker/kith` adds `KITH_PERSON`, `isKithPerson` and `kithNames` (Kith's name for a person, then the older names it sends as `aliases`), and `provisionInput` and `adoptInput` take such a person and their aliases given `withoutDiscord` (unset, still only a Discord id). `kithtown/worker/auth` adds `accountIdOfPerson` (the account any of a person's names signs in to) and `accountForPerson` (found, or made ahead as their first visit would make it, with the rooms' name for it); both take the site's `handOff` and refuse without `centralNames`.

### Patch Changes

- Updated dependencies [[`383bd23`](https://github.com/kith-town/kith-town/commit/383bd236853f0f72fce84c0a0cd5387ac6548763), [`2bbab9b`](https://github.com/kith-town/kith-town/commit/2bbab9b8fe99240eb1d5f017d29d8b0d900c0b60)]:
  - @kithtown/core@2.25.0
  - @kithtown/client@2.25.0

## 2.24.0

### Patch Changes

- Updated dependencies [[`4ed2380`](https://github.com/kith-town/kith-town/commit/4ed23801ff7d0b3fa35a0ead3fbdbb6bea5b1d10), [`8d79ec1`](https://github.com/kith-town/kith-town/commit/8d79ec1ee212a57a5fd623ec68fa5f14f10efeca)]:
  - @kithtown/client@2.24.0
  - @kithtown/core@2.24.0

## 2.22.0

### Minor Changes

- [#300](https://github.com/kith-town/kith-town/pull/300) [`a5f07aa`](https://github.com/kith-town/kith-town/commit/a5f07aae7f79b11aa56d4ce71562c56e78acdcf4) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Google sign-in in `createAuth` (`google: { clientId, clientSecret }`, migration `GOOGLE_SIGN_IN_SQL`): OpenID Connect with PKCE and the account chooser, issuer, audience and authorized party checked, an account made on the first sign-in and never joined to another by email. A signed-in player attaches Discord or Google to their account with `?link=1` on either sign-in route; the outcome lands in the `<prefix>_linked` cookie (`attached`, `already`, `taken`, `has-other`, `waiting`, `signed-out`, `failed`). Discord attached to an account born by email or Google goes in `linked_discord_id` (`LINKED_DISCORD_SQL`, needed with `password` or `google`), so the account stays `account:<id>` to the rooms and nothing a site saved has to move; `Identity.discord` carries the real Discord id for Discord, bots and Kith. Attaching, and `POST /auth/detach/ {method}` (never the last way in), need a sign-in within the last 10 minutes (a one-time token the server keeps, in the `<prefix>_fresh` cookie; else `stale`/403), so a stolen session cookie cannot add a way back in, and a detach signs out every other session. `/auth/session/` answers `methods`, which sign-ins the account has. A password reset or change also takes off any attached Google or Discord (signing in with one then asks to attach it again, `taken-off`, for 30 days, rather than making a new account), and a detach spends hand-off passes not yet redeemed; a hand-off sends on a Discord the account was born with as `discordId`, and an attached one only as `attachedDiscord`, a route to Discord sign-in where that Discord is someone, never tied or saved; and one arriving at a site where it is attached (or was taken off) signs in with Discord there: an attached Discord never makes a hand-off tie; a sign-in detached while someone signs in with it opens no session.

- [#305](https://github.com/kith-town/kith-town/pull/305) [`5451b53`](https://github.com/kith-town/kith-town/commit/5451b532aef5a2cc2c9aa9ecf8b586a112829a80) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `createAuth({ password: { pages: { signIn } } })`: a Discord or Google sign-in that a new password took off now comes back to the site's sign-in page (keeping `?to=`), where `st-sign-in` says what happened, instead of the address it was headed for.

### Patch Changes

- Updated dependencies []:
  - @kithtown/client@2.22.0
  - @kithtown/core@2.22.0

## 2.21.0

### Patch Changes

- Updated dependencies [[`7d15584`](https://github.com/kith-town/kith-town/commit/7d1558426528d21c8e0faf42b96fb38263eafb15), [`7666098`](https://github.com/kith-town/kith-town/commit/766609802e4f443bcf0dd96fd2966ff6e32d243f)]:
  - @kithtown/client@2.21.0
  - @kithtown/core@2.21.0

## 2.20.0

### Minor Changes

- [#279](https://github.com/kith-town/kith-town/pull/279) [`1e06717`](https://github.com/kith-town/kith-town/commit/1e06717e85c1e2047c91c76bb183ac597d4dfafd) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Email-and-password sign-in in `createAuth` (`password: { site, mail }`): create account, sign in, forgot and reset password, confirm email and change password, each rate-limited per caller and per address. Passwords are PBKDF2-SHA-256 with a salt per account; reset and confirm links work once and are kept only as hashes; a reset or a password change closes every session on the site (the browser that changed it gets a new one) and spends the account's hand-off passes not yet redeemed (sessions a sibling already opened end there). Its tables come from `PASSWORD_SIGN_IN_SQL` (or `passwordSignInSql(accounts)`), and `cloudflareMailer` sends the emails through Cloudflare Email Sending. Pass the Worker's `ctx` to `handle(request, ctx)` so forgot-password emails after answering. An account with no Discord id is `account:<id>` to the rooms, and `Identity.emailVerified` says whether its address is confirmed. Rate limits count an IPv6 caller by its /64 and never stop an address signing in; reset emails to one address are capped at 10 an hour, so a flood of requests can hold them back for that hour. With `handOff`, an email account is carried on to a sibling only once its address is confirmed.

### Patch Changes

- Updated dependencies [[`aa225ab`](https://github.com/kith-town/kith-town/commit/aa225abf28dbe3cb4798589e9f8f0ca3ed1621f9), [`b7fd69e`](https://github.com/kith-town/kith-town/commit/b7fd69eed81714f6ac212feda51680e45fffb264)]:
  - @kithtown/core@2.20.0
  - @kithtown/client@2.20.0

## 2.19.0

### Patch Changes

- [#283](https://github.com/kith-town/kith-town/pull/283) [`9bda02b`](https://github.com/kith-town/kith-town/commit/9bda02b08a149152fd7a2a59a627e5664f139a2f) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `@kithtown/worker/auth` hand-off: a "Sign in with" button that comes back signed out (the sibling refused, timed out or answered none, or the hand-off cookie was lost) now sets `failedMark`, as a failed Discord sign-in does, so the page can say so. A plain link stays quiet whatever went wrong. The giver echoes the button's `sign-in=1` on the way back (so a lost cookie still knows), and a hand-off that signs in clears the mark.

- [#286](https://github.com/kith-town/kith-town/pull/286) [`747b5de`](https://github.com/kith-town/kith-town/commit/747b5def0b0dbb73b1472ad1fcb72bf8d91590da) Thanks [@alxjrvs](https://github.com/alxjrvs)! - User-facing words say "Kith.town", never bare "Kith".
- Updated dependencies [[`747b5de`](https://github.com/kith-town/kith-town/commit/747b5def0b0dbb73b1472ad1fcb72bf8d91590da), [`46fe614`](https://github.com/kith-town/kith-town/commit/46fe614f8fc517834aae6cd1839a7111a9abce6a)]:
  - @kithtown/client@2.19.0
  - @kithtown/core@2.19.0

## 2.18.0

### Patch Changes

- Updated dependencies [[`8c78ab8`](https://github.com/kith-town/kith-town/commit/8c78ab8b068ec8cd8e96fe61d4276513f09edf3c), [`995ff05`](https://github.com/kith-town/kith-town/commit/995ff05cf149968f613aa9170b9bfbf23c1571b6)]:
  - @kithtown/client@2.18.0
  - @kithtown/core@2.18.0

## 2.17.0

### Patch Changes

- [#271](https://github.com/kith-town/kith-town/pull/271) [`ba11119`](https://github.com/kith-town/kith-town/commit/ba11119a36cb80e9213886fe5074fb7bc035dfb7) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `answerKithSession`: when Kith takes the answer but the table can't be read back, the table it returns moves the tally to match the new answer as well as `myIntent`.
- Updated dependencies [[`ba11119`](https://github.com/kith-town/kith-town/commit/ba11119a36cb80e9213886fe5074fb7bc035dfb7)]:
  - @kithtown/client@2.17.0
  - @kithtown/core@2.17.0

## 2.16.0

### Minor Changes

- [#257](https://github.com/kith-town/kith-town/pull/257) [`b9f3106`](https://github.com/kith-town/kith-town/commit/b9f310676c0aebca171b3c8930f184aff8232e0f) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Sign-in can hand a signed-in visitor on to a sibling site, the base of "Sign in with Kith" (`AuthConfig.handOff`). A site's `/auth/hand-off/?from=<site>&to=<path>` (a link, or with `sign-in=1` a "Sign in with" button) asks the sibling for a pass. The two sites run OAuth's code flow with PKCE between their Workers, with no secret shared. A pass lasts a minute and is spent once, only with the verifier the asking site keeps in its cookie. A code that comes back to a browser that did not ask for it is spent at once. The giving site can send a signed-out visitor to its own sign-in page (`handOff.signInPage`), told which sibling sent them. Each site keeps its own accounts and sessions, and takes hand-offs only from the one sibling it `trusts` (the central site). The receiving site ties each of its accounts to the giving site's account (`central_id`), and on the first hand-off it ties the account that the same Discord id already signs in to. A Discord id match wins: a tie moves to the account that signs in here with that Discord id, and the account left untied is reported for a hand merge. A Discord id the giver gains later is never written onto an account made without one, so its name to the rooms never changes. Such a site should sign in only through the central site, or a later Discord sign-in there makes a second account. A blank name or avatar never wipes a saved one. An account with no Discord and no test email is `account:<accountId>` to the rooms. Needs `HAND_OFF_SQL` on the giving site and `HAND_OFF_TIE_SQL` (or `handOffTieSql(accounts)`) on the receiving one.

- [#265](https://github.com/kith-town/kith-town/pull/265) [`335d97c`](https://github.com/kith-town/kith-town/commit/335d97c232b2f3edd1421946507cec0200dfd12c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Two new entries. `@kithtown/worker/usage` (and `/usage/browser`) counts which parts of a site get used, with no cookie, address, account, query or hash: page views and named events as Workers Analytics Engine points, ids taken out of each route, nothing sent when the browser asks not to be tracked. `@kithtown/astro/changelog` reads a site's changelog from `main`'s history at build time (`readChangelog`, `changelogFromLog`, by the day each change reached main) and writes its Atom feed (`changelogFeed`).

### Patch Changes

- Updated dependencies [[`2da6fd8`](https://github.com/kith-town/kith-town/commit/2da6fd8662cdfb1245fd3486678087b02034d288)]:
  - @kithtown/core@2.16.0
  - @kithtown/client@2.16.0

## 2.14.0

### Minor Changes

- [#235](https://github.com/kith-town/kith-town/pull/235) [`6c1fbf1`](https://github.com/kith-town/kith-town/commit/6c1fbf19c5880ba3a982e2a4401c4584c2e6997c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Game packs: `@kithtown/core` has the pack envelope (`PackMeta` with a `LicenceTick`), why a pack cannot be listed for everyone yet (`packListingRefusals`, `isPackListed`), the licence tick's words and report reasons. `@kithtown/worker/packs` is a site's pack shelf in D1 (`packShelf`, `packShelfSql`): the listing, one report per reader, a site admin's hide, dismiss and queue, and an account's export and removal. A site with older tables names its own and keeps its data.

### Patch Changes

- Updated dependencies [[`f40d574`](https://github.com/kith-town/kith-town/commit/f40d574a2841f80a30ef1b31aacfb86cf5bd2c75), [`6c1fbf1`](https://github.com/kith-town/kith-town/commit/6c1fbf19c5880ba3a982e2a4401c4584c2e6997c)]:
  - @kithtown/client@2.14.0
  - @kithtown/core@2.14.0

## 2.13.0

### Minor Changes

- [#221](https://github.com/kith-town/kith-town/pull/221) [`5e8af16`](https://github.com/kith-town/kith-town/commit/5e8af16bb1566bdc97b8531f6447eb263b67069b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Sign-in answers `GET /auth/export-account/`: the account's data as one JSON download (`AccountExport`), its sign-in (no session or secret) plus whatever the site's new `exportAccount(who)` answers, by section. It is served only where the site sets `exportAccount`, and only to its own pages. It is `removeAccount`'s counterpart, so a site offers export and delete from the same kit routes.

- [#243](https://github.com/kith-town/kith-town/pull/243) [`03e5a7e`](https://github.com/kith-town/kith-town/commit/03e5a7e15e4ee9cb8ed3fa285a1dd41274427ce0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A Discord Activity in the kit: `@kithtown/worker/activity` (the launch at the root, and checks that hold the portal's URL Mappings to a checked-in list, offline and live), `@kithtown/worker/activity/browser` (launch detection, the Embedded App SDK sign-in against `createAuth`'s `activity`, the Activity store, frame URL mapping and link routing) and `@kithtown/worker/activity/mappings`. The SDK stays the site's own dependency.

- [#232](https://github.com/kith-town/kith-town/pull/232) [`c933eec`](https://github.com/kith-town/kith-town/commit/c933eecac0587229c30977096db1849c1ec8dce3) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `@kithtown/worker/kith`: the half of a game site's Kith link that is the same on every site. `kithSiteAnswer` answers Kith's calls to a site's `KithSite` entrypoint, `provisionInput` and `adoptInput` check what Kith sends, and `siteGateway`, `kithTableOf`, `linkKithTable`, `answerKithSession`, `syncKithSeat` and `pressKithStop` reach Kith's gateway as a signed-in player, refusing with `KithRefusal` codes each site words its own way.

### Patch Changes

- Updated dependencies []:
  - @kithtown/client@2.13.0

## 2.7.0

### Minor Changes

- [#200](https://github.com/kith-town/kith-town/pull/200) [`947dc32`](https://github.com/kith-town/kith-town/commit/947dc32f0b160a2c09c929d35a6286b0faa83564) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `@kithtown/worker/feedback`: a site's feedback desk (SalvageUnion.io's, made general). `feedbackDesk({ repo, userAgent, sources })` accepts a player's suggestion or report into D1 (`FEEDBACK_SQL`), sweeps waiting notes into labelled GitHub issues with no name on them, and drops an account's notes when it goes.

## 2.5.0

### Minor Changes

- [#196](https://github.com/kith-town/kith-town/pull/196) [`6e1abe9`](https://github.com/kith-town/kith-town/commit/6e1abe9eb8ede24f9dcf375a45f9e21192e5af8d) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Sign-in can keep its accounts and sessions in tables of the site's naming (`AuthConfig.tables`, a last `tables` argument on each store call, `seedAccountsIn` for tests, and `SharesTable.accounts`), for a database that already has a `sessions` or `accounts` of its own. `SIGN_IN_SQL` and `TEST_SIGN_IN_SQL` still name the default tables: a site that renames them writes its own migration.

## 2.1.0

### Minor Changes

- [#165](https://github.com/kith-town/kith-town/pull/165) [`fa282f7`](https://github.com/kith-town/kith-town/commit/fa282f71bdc0d8e6919c8cc09a7bafb6d9e961ec) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Baseline response headers and the 404 page for every site. `kithtown({ headers: true })` puts the family's baseline (HSTS, nosniff, frame DENY, referrer and permissions policies) in front of the site's own `_headers`, whose CSP stays its own; `withBaseline` from `@kithtown/astro/headers` does the same for a build that isn't Astro's. `refuse: { notFound: true }` refuses a build with no `404.html`, and `@kithtown/worker`'s `notFoundPage` answers a Worker's miss with that page, a 404 status and no cache.

- [#183](https://github.com/kith-town/kith-town/pull/183) [`eca0ba7`](https://github.com/kith-town/kith-town/commit/eca0ba75862b56e12c7c347ddada11fc842a783d) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Two jobs both game sites did on their own: `@kithtown/worker/photos` (check, name, store, serve and clean up player pictures in R2) and `archiveRooms` in `@kithtown/worker/rooms` (the nightly backup of every room's dump to R2, with a manifest).

## 2.0.0

### Major Changes

- [#160](https://github.com/kith-town/kith-town/pull/160) [`a0d4ca3`](https://github.com/kith-town/kith-town/commit/a0d4ca36e4ec03d77d85a72307671386071927bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SRD.town is now Kith.town. Every package moves to a new name: `srdtown` is now `kithtown`, `@srdtown/*` is `@kithtown/*`, and `@srdtown/kith` (Kith's /v1 client) is `@kithtown/client`. The CLIs `srdtown-gates` and `srdtown-rules` are `kithtown-gates` and `kithtown-rules` (`kithtown gates|rules`). `<st-srdtown-stamp>` is `<st-kithtown-stamp>`, now Kith's round table and "Kith.town", linking to dev.kith.town, and the footer's `srdtown-stamp` part is `kithtown-stamp`. `/api/info.json` sends `kithtown: { compat }`; `parseApiInfo` still reads a 1.x site's `srdTown`. The old packages are deprecated with a pointer here. To move a site: swap the dependency and imports (`srdtown/ui/button` becomes `kithtown/ui/button`), the bin names, and any `st-srdtown-stamp` tag.

## 1.4.0

### Minor Changes

- [#156](https://github.com/SRD-town/srdtown/pull/156) [`407a99e`](https://github.com/SRD-town/srdtown/commit/407a99ec83bab45ce1c709fe55f8211e03938866) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `wranglerProblems` takes `{ traces: true }` to also require `observability.traces`, so a slow request can be followed. Without it the result is unchanged.

## 1.3.0

### Patch Changes

- [#132](https://github.com/SRD-town/srdtown/pull/132) [`47ccab2`](https://github.com/SRD-town/srdtown/commit/47ccab2543429e9ccf67118c15f8593c0202eaed) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Point the repository links at the new GitHub home, SRD-town/srdtown.

## 1.1.0

### Patch Changes

- [#125](https://github.com/jrvs-works/srdtown/pull/125) [`69c7013`](https://github.com/jrvs-works/srdtown/commit/69c701371d568a1350548a0dc5f4598f18acade2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The kit's name in the READMEs is now SRD.town. Package names stay `@srdtown/*`.

## 1.0.0

### Major Changes

- [#111](https://github.com/jrvs-works/srdtown/pull/111) [`0a96b77`](https://github.com/jrvs-works/srdtown/commit/0a96b77fdfa185fc998b4e854b66130f9eb2190b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SrdTown 1.0. The Stage 1 exit check passed: SalvageUnion.io and Duality Town run on the kit with builds identical to before it. From 1.0 on, the packages follow semver, so a breaking change needs a major version and sites can take minor and patch updates automatically. No code changes in this release.

## 0.15.1

### Patch Changes

- [#61](https://github.com/jrvs-works/srdtown/pull/61) [`25cef94`](https://github.com/jrvs-works/srdtown/commit/25cef9474bef09a6204cdb69b8dd994bd440f56e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `cspProblems` reads a `_headers` file's policies as a browser applies them. A policy that leaves a directive out restricts nothing there, so a path's extra `frame-ancestors`-only policy no longer counts as an unguarded `connect-src` or a blocked Web Analytics beacon, as long as the site-wide `/*` policy restricts `connect-src` (or the path's own does). A path that detaches the site-wide policy (`! Content-Security-Policy`) must guard reports itself. Comma-joined policies are read apart, and keywords such as `'self'` match in any case.

## 0.10.0

### Patch Changes

- [#48](https://github.com/jrvs-works/srdtown/pull/48) [`fe74c65`](https://github.com/jrvs-works/srdtown/commit/fe74c657bffc8ec859f0345c37f195f6e8fed24c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `handleErrorReport` logs a browser error's headline as its message, so Workers Logs no longer shows its first stack frame in its place.

## 0.7.0

### Minor Changes

- [#38](https://github.com/jrvs-works/srdtown/pull/38) [`dc5de29`](https://github.com/jrvs-works/srdtown/commit/dc5de298f695a454e30040931df6f1f09ab523e2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `createAuth` gains three opt-ins a site turns on, each answered at its `AUTH_PATHS` default when the site's own paths name none:
  
  - `activity`: a Discord Activity's frame signs in through `GET`/`POST activity`, its cookies partitioned, its POSTs counted as the site's own. It honours `claimWaiting` and the callback's race retry; a Discord failure mid-trade is reported and answered 401, an account it cannot save reported and answered 500 in JSON. Other methods there are a 405.
  - `callbackOrigin` with `previewSuffix`: a preview build's round trip comes back through the one listed callback and is handed on, only to one DNS label followed by the site's own preview suffix.
  - `testSignIn`: email-and-password test accounts, with `TEST_SIGN_IN_SQL`'s columns. A sign-up that loses a race for its email is a 409; from the Activity's frame its session cookie is partitioned.
  
  Every sign-in now opens its session first, then closes the one the browser's cookie named. `SessionAnswer` gains `person`, a test account's `Identity.discordId` is a `test:` stand-in, and `Account.discordId` may be `null` (a test account).
  
  Where a site's paths give two names the same path, the first listed now wins (it was the last), so a site's own paths win over an opt-in's default.
  
  HEAD and OPTIONS on every auth path are left to the site, and a sign-in stands (reported) when the browser's earlier session cannot be closed.

### Patch Changes

- [#36](https://github.com/jrvs-works/srdtown/pull/36) [`a47b7f7`](https://github.com/jrvs-works/srdtown/commit/a47b7f7a66a362ef26c68e66c1ef5cd592f3fce2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The browser reporter drops Trusted Types violations from scripts the site does not serve (no source file, `blob:`, extensions, other origins).

## 0.6.1

### Patch Changes

- [#34](https://github.com/jrvs-works/srdtown/pull/34) [`d32cb4f`](https://github.com/jrvs-works/srdtown/commit/d32cb4f0b87d25c849ef5502542e88fe9310f6e1) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `bareUrls` (and so `handleErrorReport` and the browser reporter) reads each character a bounded number of times. A report full of `scheme://` runs with no query no longer costs time that grows with the square of its length.

## 0.2.0

### Minor Changes

- [#8](https://github.com/jrvs-works/srdtown/pull/8) [`53ce7e5`](https://github.com/jrvs-works/srdtown/commit/53ce7e551e196d3e075a37177533966f9d1e7aa6) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Adds `@srdtown/worker/backup`: backup files with an envelope per site and kind (`backupFormat`, `parseBackupText`, `backupFileName`), `planImport` to merge an import without duplicates, and read-only share links in D1 (`createShares`, `sharesSql`).

- [#6](https://github.com/jrvs-works/srdtown/pull/6) [`6b05986`](https://github.com/jrvs-works/srdtown/commit/6b0598656412ea993a08310cc049250d56486f59) Thanks [@alxjrvs](https://github.com/alxjrvs)! - First release of `@srdtown/worker`, the server half of an SRD site: Discord sign-in with accounts and sessions in D1 (`/auth`), D1 helpers, the sign-in tables and a `bun:sqlite` test harness (`/d1`, `/d1/testing`), and error reporting on Workers Issues for the Worker, the browser and a site's gate (`/errors`, `/errors/browser`, `/errors/check`). It replaces `@srdtown/observability`, which was never published.

- [#13](https://github.com/jrvs-works/srdtown/pull/13) [`d7ed36c`](https://github.com/jrvs-works/srdtown/commit/d7ed36c425167dea423854488d541af4dc00ec64) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Adds `@srdtown/worker/rooms`: live tables on Durable Objects (`RoomHub`, `acceptSocket`, `toRoom`, `readMessage`, presence), room storage migrations (`migrateRoom`, `storageSql`, and `testRoomSql` in `/d1/testing`), and whole-room dumps for backup and restore (`dumpRoom`, `loadRoom`).
