# @kithtown/client

## 5.5.0

### Minor Changes

- [#563](https://github.com/kith-town/kith-town/pull/563) [`46d169f`](https://github.com/kith-town/kith-town/commit/46d169f97f758fa641afa67d53e1e824e16bacba) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A game site can answer `KithSite.characters`: who plays which character on a linked campaign, asked each time Kith.town shows them, so none is copied and none can be out of date. `charactersOf` checks what it is asked. A site with it needs no `syncKithSeat`. Where a site can't say, a seat and a wiki page have `characterAway`, the site's name, and `<st-wiki>` says the character couldn't be loaded.

- [#562](https://github.com/kith-town/kith-town/pull/562) [`04b34de`](https://github.com/kith-town/kith-town/commit/04b34de468d5b803a60c8680a633fe75e21298c3) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-campaign-people>` puts each player's character first and the player's name under it, with "No character yet" (`no-character-label`) for a player without one. `<st-wiki>` says the same on the page of a player who has no character, which Kith.town now marks with `noCharacter`.

## 5.3.0

### Minor Changes

- [#552](https://github.com/kith-town/kith-town/pull/552) [`4b8982a`](https://github.com/kith-town/kith-town/commit/4b8982a0fdc1e7e1aa203581c474aba137fb0012) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kith.town's API: a campaign's game is its `system`, in its GM's words, on `POST /circles/{id}/campaigns`, `PATCH /campaigns/{id}` and the campaign's plan. New: `POST /campaigns`, which makes one without naming a circle. A circle setting's `kind` can be `hour`. Gone: `/circles/{id}/games`, editing the games catalogue, a plan's `games`, `gameId` and `gameName`, a circle setting's `max`, and choosing `organisers` for who can see a campaign.

- [#556](https://github.com/kith-town/kith-town/pull/556) [`26438d8`](https://github.com/kith-town/kith-town/commit/26438d845edd3617766d03df721033b9a48f2866) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A session's note from its GM ("Level up before Saturday"): `note` on an agenda entry, a session and the rows of a campaign's plan, and shown by `<st-campaign-card variant="member">` under the next session (part `note`), with nothing for a site to do. Kith.town's API: `PUT /sessions/{id}/note` writes it; `backOn` on a listing, a plan and `POST /campaigns/{id}/transition` is the day a break ends by itself, which `PUT /campaigns/{id}/back-on` changes; `GET` and `POST /campaigns/{id}/skip` call off every session in a range of dates.

- [#551](https://github.com/kith-town/kith-town/pull/551) [`2d05048`](https://github.com/kith-town/kith-town/commit/2d0504886d8bcb35d407378a6bcc7bf6ba35e3e9) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A campaign's Kith.town wiki on a game site, to read and to write. `<st-wiki>` (`kithtown/kith/ui/wiki`) draws all of it: pages by kind, search, links, GM notes, pictures, history and the editor. Its `door` is `wikiDoor(url)`, which the site's Worker answers with `answerKithWiki` (`kithtown/kith/worker`). `startWikiPage` begins a page from something the site has, like an NPC. The client has the wiki's calls, and `fakeKith` keeps one.
  
  `signOutHere` now also warns of a wiki page that isn't saved yet, and removes it.

- [#555](https://github.com/kith-town/kith-town/pull/555) [`7f17fbf`](https://github.com/kith-town/kith-town/commit/7f17fbf5590b6af92377f83ab24c7f9641716592) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The contract has when people can play: `/me/availability`, and `/campaigns/{id}/availability` for whoever runs one. Both answer on kith.town only.

## 5.2.0

### Minor Changes

- [#545](https://github.com/kith-town/kith-town/pull/545) [`da734c7`](https://github.com/kith-town/kith-town/commit/da734c7444ad97cd8759e5ce78d641ae0aac5496) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kith.town's API: asking to join takes an optional `message`, which whoever runs the campaign reads on `joining` and on the Inbox's `ask` item. Gone: signing up as `interested`, `POST /campaigns/{id}/interest`, `/me/tokens`, `/circles/{id}/signups`, `/views`, a campaign's `kind` and `autoResolvePolls`, a session's `sync`, and `api.kith.town`.

- [#543](https://github.com/kith-town/kith-town/pull/543) [`d31b9c7`](https://github.com/kith-town/kith-town/commit/d31b9c72838ea5aef4429065618f239e8102b293) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kith.town's API: the Inbox's `find-date` item and `POST /campaigns/{id}/no-date`, `slots` on a campaign's date poll, and whether somebody has said how they want to hear about sessions (`answered`), and whether they want the bot’s DMs whatever a GM chose (`always`).

- [#547](https://github.com/kith-town/kith-town/pull/547) [`0864696`](https://github.com/kith-town/kith-town/commit/0864696260a86d8b651ff65aa31170dd997f1362) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Players can add their own recap of a session on Kith.town. Each recap says whether a player wrote it (`byPlayer`) and whether it is the reader's own (`mine`), and `<st-campaign-card>` shows the GM's where there is one. The contract has the campaign wiki's routes, for kith.town alone.

## 5.1.0

### Minor Changes

- [#539](https://github.com/kith-town/kith-town/pull/539) [`529bcda`](https://github.com/kith-town/kith-town/commit/529bcda1695b68ee4e2e48590597b16109de3518) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-safety>`: a GM edits a line or veil, or makes it the other kind, and puts back one just removed; anybody adds one in a single step, with common ones to start from; and the list is read again every minute, so a change made on Kith.town or a game site shows on the others. New `change` in `SafetyChange`, `changeLine` on the client, and `conduct` and `box` slots for a site's own.

## 5.0.0

### Patch Changes

- [#537](https://github.com/kith-town/kith-town/pull/537) [`d217595`](https://github.com/kith-town/kith-town/commit/d217595a1b898c305551f6dee6fa6aa26f55b9a7) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The feedback desk emails notes instead of filing public GitHub issues.
  
  `feedbackDesk({ repo, userAgent, sources })` is now `feedbackDesk({ to, name, sources })`: `to` is the site's own address (`feedback@…`), which notes also come from unless `from` says otherwise. `desk.sweep(db, token, fetch, now)` is now `desk.sweep(db, env.EMAIL, { now, staging })`, with `EMAIL: bindings.sendEmail({})` on the Worker and the domain onboarded to Cloudflare Email Sending. `issueFor` is now `mailFor`, and a sweep's `filed` is `sent`. The table is unchanged. Drop the `GITHUB_FEEDBACK_TOKEN` secret.

## 4.1.0

### Minor Changes

- [#521](https://github.com/kith-town/kith-town/pull/521) [`2f1e5e6`](https://github.com/kith-town/kith-town/commit/2f1e5e6d145467a08a72f17a63499a9939235bd0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - An agenda entry on a campaign you run names who can't make it (`out`), `/agenda/past` reads a month of what your campaigns have played, a campaign you're in says whether you run it (`runs`), and the inbox has a kind of its own for a new line or veil (`lines`). A session on hold says whether calling it off reaches Discord (`tellsDiscord`).

- [#523](https://github.com/kith-town/kith-town/pull/523) [`9e39a19`](https://github.com/kith-town/kith-town/commit/9e39a19c94bf686a3476d7f31391e50f1dc90086) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-sign-in>` says what is wrong under each field, in place of the browser's own bubbles, and takes a `heading` for somebody on the way to something ("Join The Rust Road"): making an account and signing in then stand side by side. `<st-campaign-card>` tags a campaign its reader asked to join (`asked`, worded by `asked-label`). In Kith.town's API a campaign in a list says when you asked to join it (`askedAt`).

### Patch Changes

- [#520](https://github.com/kith-town/kith-town/pull/520) [`5187e08`](https://github.com/kith-town/kith-town/commit/5187e0838351132ab510e50a420cd74ad2665cb9) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `kithCampaignId` reads a campaign's address as Kith.town now writes it, `https://kith.town/games/<id>`, with or without a tab after it.

- [#534](https://github.com/kith-town/kith-town/pull/534) [`7d68c49`](https://github.com/kith-town/kith-town/commit/7d68c4904b5b4efe31c7375f2ad911aec4f8b0b0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A campaign starts by itself with its first regular session, so nothing has to move it to `RUNNING`. A forming campaign can take an unnamed session, which is its Session 1.

- [#533](https://github.com/kith-town/kith-town/pull/533) [`52ab9fb`](https://github.com/kith-town/kith-town/commit/52ab9fb07c0ba714895f79b3cdc0da449728b95a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The contract has the call that changes a campaign's line or veil, which Kith.town alone makes for its GM.

- [#522](https://github.com/kith-town/kith-town/pull/522) [`cd78eda`](https://github.com/kith-town/kith-town/commit/cd78eda1c3458a330e9995aac27e42c3205df991) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A session says whether its date can be unlocked (`can.unlock`), and its GM can unlock it.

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

### Patch Changes

- [#513](https://github.com/kith-town/kith-town/pull/513) [`664990e`](https://github.com/kith-town/kith-town/commit/664990e866fe5e36ae1b91b30a1873c666c0f167) Thanks [@alxjrvs](https://github.com/alxjrvs)! - What the design audits of the three sites found that belongs in the kit.
  
  **To change in a site**
  
  - `--st-danger` and `--st-on-danger` are now only the fill and words of a button that can't be taken back, one red (`#9c1f1f`) on every site. Red words and outlines read the new `--st-danger-ink`, which is lighter on dark by itself. A site that set `--st-danger` for words sets `--st-danger-ink`; one that set it for buttons drops it. On a dark side, `--st-side-danger-edge` and `--st-side-danger-ink`.
  - Elements draw a focus ring in two parts, light then dark, and no longer read `--st-focus`. `kithtown/ui/focus.css` gives the site's own controls the same ring, and leaves room under a stuck bar.
  - On a phone `<st-sheet halves>` and `<st-campaign halves>` stand in one order: name and actions, tabs, side, page. `--st-pages-stick: sticky` keeps the tabs at the top.
  - `<st-sign-in>` asks for a password once, with a Show button and its rule under it. A test that filled in "Password again" stops doing so.
  - The theme toggle's first press always changes what is on screen.
  - The Kith.town section on a game site takes that site's fonts and surfaces; only the mark keeps its colour. Signed out, `<st-link-dialog>` says "Sign in to start a campaign" and nothing about deleting an account.
  - The words are "Stop Sign" and "X-Card" everywhere, the Discord bot's included.
  
  **New**
  
  - `kithtown/ui/focus` (`keepPlace`, `markPlace`, `backTo`, `focusWords`, `focusPage`) and `kithtown/ui/say` (`say`): where the keyboard goes when what it pressed is gone, and one polite status line a page.
  - `<st-offline>`, `<st-dialog guard>`, `<st-stop-notice band>`, `<st-sign-in reason>`, `<st-state kind="error">`, and `first` on `confirmDialog()`.
  - A dialog opened from a menu gives focus back to the menu's button. A question about something that can't be undone starts on its safe button.
  - Tabs that don't fit fade at the end that has more, and the picked one stays in view.
  - `<st-search>` says how many results it found, and its empty message is no longer a list.
  - Checkboxes, radios and selects are drawn alike on every device. High contrast mode shows what is picked, pressed and current. On touch screens small buttons take a 44px press and fields use 16px text.
  - Tokens for the corners, head and lettering of dialogs, questions and safety cards.
  - `readChangelogWeeks` (`kithtown/astro/changelog`): what's new by the week, new things apart from fixes.
  - `zoneLabel` and `zoneName` in the core: "New York, America (GMT-5)".
  - The `textFloor` gate: no text under 12px.

- [#510](https://github.com/kith-town/kith-town/pull/510) [`de1d5c3`](https://github.com/kith-town/kith-town/commit/de1d5c323ee320af318c5e29db4a338f8e6eaaa0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - - `<st-stop-sign strip>`: on a phone or tablet the stop sign stands in a solid strip along the window's foot instead of floating over the page. `--st-stop-strip` sets its height, `--st-stop-strip-ground` and `--st-stop-strip-line` its colours, and a `tools` slot holds what a site puts at its right end. Without `strip` nothing changes.
  - `<st-account-menu>` closes when the keyboard moves on past it.
  - `<st-dialog>` no longer closes on the second press of a double press on what opened it, nor does that press answer `<st-confirm>`.
  - `<st-segmented>` shows which option is picked in Windows high contrast.
  - The React, Svelte and Astro `Button` takes `expanded`, for a button that shows and hides something.
  - The API document says a player who left "deactivated" their account, as Kith.town now does.

## 3.14.0

### Patch Changes

- [#485](https://github.com/kith-town/kith-town/pull/485) [`6737632`](https://github.com/kith-town/kith-town/commit/6737632e31493b0bd12ac0655cd41de33b51335a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The stop sign's calls can answer 429: Discord didn't say whether somebody has the campaign's role.

## 3.13.0

### Minor Changes

- [#478](https://github.com/kith-town/kith-town/pull/478) [`4369275`](https://github.com/kith-town/kith-town/commit/436927575aa254a82f11a2505ced9d3d243765b2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The Inbox has the kind `account-off`: a player on a campaign you run deleted their Kith.town account and still has a seat there, or a place in one still forming (`signedUp`). A circle's settings no longer hold the reminder ladder or "Still on?" hours, which nothing read, so no field is of the kind `list`.

- [#469](https://github.com/kith-town/kith-town/pull/469) [`4e2c6ff`](https://github.com/kith-town/kith-town/commit/4e2c6ff80e9f084fea2c68c7ef4417e2d5378454) Thanks [@alxjrvs](https://github.com/alxjrvs)! - People ask to join a campaign and whoever runs it answers. `PUT /v1/campaigns/{id}/signup` answers `asked`, a listing's `mine` may be `asked` or `declined`, and `open` follows the campaign's own switch (`acceptingSignups` on its plan and roster). The Inbox has the kinds `ask`, `place` and `server-invite`, (whose `place` may be `declined` or `left-out`), answered with `PUT /v1/asks/{id}` and `POST /v1/asks/{id}/seen`. The server door (`/v1/door/{id}`, `/v1/circles/{id}/door`) is gone, and a listing's `held` is always false.

- [#475](https://github.com/kith-town/kith-town/pull/475) [`f1eecc3`](https://github.com/kith-town/kith-town/commit/f1eecc306baa6bec95b2af1deadf2be5e5dd2266) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A concluded campaign says so. `managedTable` answers `concluded`, with nothing next, and `<st-campaign-card variant="member">` reads "This campaign has concluded." (`concluded-label`) instead of offering its GM a day to set. Its links also refuse a `javascript:` address with a tab or a control character hidden in it.

- [#472](https://github.com/kith-town/kith-town/pull/472) [`0e66314`](https://github.com/kith-town/kith-town/commit/0e66314e1c06c63cc3dfd3874b633952bb01d5ba) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `leave` takes `leftAt`, when a player left on your site, for a leaving told late: Kith changes nothing for somebody who has taken a place at the campaign since.

- [#470](https://github.com/kith-town/kith-town/pull/470) [`006e1ba`](https://github.com/kith-town/kith-town/commit/006e1ba8998099639a35cc85861c8240109c0bbd) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `PATCH /v1/campaigns/{id}` takes `sessionsMade` with a new regular day: whether the sessions already made move to it. A campaign's plan lists them under `regular`.

- [#474](https://github.com/kith-town/kith-town/pull/474) [`6132995`](https://github.com/kith-town/kith-town/commit/6132995e37b8670a631350db1aa26e5e193bc5e4) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The session says whether you are in any campaign, signed up for one or waiting on one (`placed`), and a campaign you may run says whether you are its GM (`runs`).

- [#471](https://github.com/kith-town/kith-town/pull/471) [`916dae4`](https://github.com/kith-town/kith-town/commit/916dae4fc911755fc3ed559be70e2811ee5219bd) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A GM's answer to an evening on hold can carry the days to ask the table about (`slots`), and `GET /sessions/{id}/days` offers the next few evenings with what else they have on.

- [#473](https://github.com/kith-town/kith-town/pull/473) [`10d6aec`](https://github.com/kith-town/kith-town/commit/10d6aec80b2f7a8952adde836e16954e0a753f3c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A session you run says whether you may write its recap and which recaps are yours, and Kith.town's own site can write down who came, change a recap and say there won't be one.

- [#476](https://github.com/kith-town/kith-town/pull/476) [`09f6eff`](https://github.com/kith-town/kith-town/commit/09f6efff5fdbc22c5ad8add70da194050183e800) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A campaign's listing carries its circle's `slug`, for a link to the circle's page, or null where it has none.

### Patch Changes

- [#477](https://github.com/kith-town/kith-town/pull/477) [`94e2906`](https://github.com/kith-town/kith-town/commit/94e2906b6d06d72bac6ba3719cd213cdb67f1539) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Nobody is sent to a central site that is down. With `handOff.health` (`/healthz`), a "Sign in" button asks the trusted site first and, while it is away, keeps the visitor on your own page with `awayMark`. `readManagedTable` logs an error when Kith.town can't be asked, so it is counted.

## 3.12.0

### Minor Changes

- [#458](https://github.com/kith-town/kith-town/pull/458) [`bad5817`](https://github.com/kith-town/kith-town/commit/bad5817ec74ccc35eddf3d52be714d5cd4f66be3) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `POST /v1/sessions/{id}/change` gives a session another time or place. A campaign's plan says its `usualPlace`, and a session's says `placeSaid`, `voiceChannelId` and `can.change`.

- [#462](https://github.com/kith-town/kith-town/pull/462) [`a1f564e`](https://github.com/kith-town/kith-town/commit/a1f564e77967358f00fe01772ddb7c192150b520) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Codes of conduct are each GM's own: `GET` and `PUT /v1/me/conduct`, `GET /v1/homes/{slug}/conduct`, and `PUT /v1/campaigns/{id}/conduct` for one campaign's.

- [#464](https://github.com/kith-town/kith-town/pull/464) [`128632a`](https://github.com/kith-town/kith-town/commit/128632a24c0f997ce00a742afd488c858d7fa5f9) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A session that moved, has another closing time or place, is off, or is back on waits in the Inbox (`news`) until it is read (`POST /sessions/{id}/news-read`).

- [#460](https://github.com/kith-town/kith-town/pull/460) [`ee37b32`](https://github.com/kith-town/kith-town/commit/ee37b328fac0bffd87c3b6c2e42ea64daab66f5a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `GET /v1/me/people` lists who has signed up to a campaign still forming: each of a person's `tables` says `signedUp`.

- [#466](https://github.com/kith-town/kith-town/pull/466) [`82ca6ac`](https://github.com/kith-town/kith-town/commit/82ca6acdaeef04a016f856a846bc34fa3ddb33e9) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-safety` is a campaign's Safety tab on a game site: what the stop sign does, its lines and veils, its codes of conduct and a suggestion box. `kithSafety` and `safetyChangeOf` (`kith/worker`) are the site's way to Kith.town for it, and `KithClient` has `lines`, `addLine`, `removeLine`, `conduct` and `suggest`.

## 3.10.0

### Minor Changes

- [#451](https://github.com/kith-town/kith-town/pull/451) [`1670bed`](https://github.com/kith-town/kith-town/commit/1670bed01f38b081e35c479fa336d5cd943523c9) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A player's character reaches Kith.town before their campaign starts there: `syncKithSeat` now finds the seat of somebody signed up to a campaign still being set up, with its sheet. `syncKithSeat(…, null)` takes the site's own character off the seat of a player who plays none any more, and leaves one from elsewhere. A roster's `Seat` says on the player's own, as `characterSite`, which game site the character is from, and leaves out `sheetUrl` wherever it leaves out the person.

- [#436](https://github.com/kith-town/kith-town/pull/436) [`1baf912`](https://github.com/kith-town/kith-town/commit/1baf9126d1567cbac5dc3a92f7eecd4105ada145) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Date polls in the Inbox (`poll`), settling one (`POST /polls/{id}/settle`), and what a stop sign reached: `channel` (the game has a Discord channel; it needs none), `gmReached` (the GM was emailed or DMed).

- [#446](https://github.com/kith-town/kith-town/pull/446) [`67013d6`](https://github.com/kith-town/kith-town/commit/67013d6c89a89ce3e3af84b98d617d4a143d27f8) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A session's GM can play without whoever can't make it (`POST /sessions/{id}/play`) and put a called-off one back on (`POST /sessions/{id}/restore`). Agenda rows say when a date poll is moving a session (`moving`) and when the GM already plays without you (`excused`), and a campaign's plan lists what was called off (`calledOff`).

## 3.9.0

### Minor Changes

- [#443](https://github.com/kith-town/kith-town/pull/443) [`b7a0b4a`](https://github.com/kith-town/kith-town/commit/b7a0b4ab90e1b60c193f2bc103fe35515961ff3a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The `/v1` contract has a campaign's lines and veils (`/homes/{slug}/lines`): what stays out of its story, or out of view. They are read and written on kith.town alone, so a site's gateway and an API token are refused them.

- [#389](https://github.com/kith-town/kith-town/pull/389) [`1dc0baa`](https://github.com/kith-town/kith-town/commit/1dc0baaee309f23a24b3c5d01ae8766c86b0dd40) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-link-dialog>` (`kithtown/kith/ui/link-dialog`): what a game site asks before a player's first campaign there. It says that campaigns are kept on Kith.town, what each side keeps, and what goes if they delete their Kith.town account. Given `tables`, it also asks whether the campaign is one of the tables they already run on Kith.town; `linked` asks only that, and `away` says to wait while Kith.town isn't answering. The client's `tablesToLink()` reads those tables, and `siteCampaign` takes the picked one as `campaignId`. `<st-dialog>`'s heading is now a part (`heading`), so a site can style it.

## 3.8.0

### Minor Changes

- [#427](https://github.com/kith-town/kith-town/pull/427) [`9da02c4`](https://github.com/kith-town/kith-town/commit/9da02c44a5a407635074740f0dbc2a06e9e6131c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A seat given up, or taken away, is given up everywhere. `KithSite` has a new call, `unseat`: Kith.town sends it when a player leaves the linked campaign there or whoever runs it takes them off, with `leftAt`, when that was: a seat they took on the site since then stands. `SeatInput` has `invitedAt`, when the person, or whoever runs the campaign, chose the seat, so a site can keep somebody who left it since from being seated again, or by a campaign that only started. The client's `leave(campaignId)` gives a seat up through a site's gateway, and `leave(campaignId, { removed: true })` says the site's GM took them off. `seat(campaignId, { invited })` can now say whether the player followed your invite just now (`true`) or only their page opened (`false`): somebody who has left the campaign on Kith.town is refused on the second, not seated again. For a site that says neither, Kith.town goes by whether the site still had them when they left; one without `unseat` keeps them until it has it.

### Patch Changes

- [#441](https://github.com/kith-town/kith-town/pull/441) [`817cdbc`](https://github.com/kith-town/kith-town/commit/817cdbc06e1dc34a066e43322e378dddcd0e26ef) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A survey template can say which campaigns it is for (`about`), and a survey question whose safety and session zero tools it uses (`credits`).

## 3.7.0

### Minor Changes

- [#438](https://github.com/kith-town/kith-town/pull/438) [`4037182`](https://github.com/kith-town/kith-town/commit/403718202e7f9c0040661e0a87a407ebefaa9427) Thanks [@alxjrvs](https://github.com/alxjrvs)! - One stop sign for every site, kept by Kith.town. `<st-stop-sign>` is the red round button floating at the lower left of a campaign's pages (`games` where a page is about more than one; `--st-stop-sign-lift` raises it over a bar at the foot), and `<st-stop-notice>` is the pause while it is up, with who pressed it shown to the GM alone, when they ask. `client.stop(slug, id?)` now reaches Kith.town, which refused every press sent through a site's gateway; `client.stopSign(slug)` reads the sign and `client.resume(slug, ids?)` takes it down. `kithtown/kith/worker` gains the rules a site's room keeps its copy by (`pressStop`, `liftStop`, `stopSeen`, `hearKithStop`), `tellStop`, `resumeKithStop`, and `KithSite.linked` and `KithSite.stopped`, which Kith.town calls whenever a campaign's sign goes up or comes down. `kithtown/bot/stop-sign` adds `stopResumedContent`.

- [#421](https://github.com/kith-town/kith-town/pull/421) [`364b366`](https://github.com/kith-town/kith-town/commit/364b3663b821b37a8394d8cbc87b5ab83f46cd0e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `RosterMembers` lists who has signed up to a campaign still forming (`signups`) and which GM is asked when a player can’t make it (`asks`), and a campaign's maker is its GM. An agenda entry carries its campaign's name, how many people are out (`quorum.saidOut`) and whether you are a ghost there; a session's roster marks its ghosts; and an invite's preview says what it plays, when, how many seats are left and what joining would do.

- [#435](https://github.com/kith-town/kith-town/pull/435) [`7dc266c`](https://github.com/kith-town/kith-town/commit/7dc266cb0ad6e56fa6eb56c9de259a3b934e658c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Only the campaign's own GM learns who pressed the stop sign, and `client.stop` answers `toldGm`: whether the campaign had a GM to tell.

- [#431](https://github.com/kith-town/kith-town/pull/431) [`08d983d`](https://github.com/kith-town/kith-town/commit/08d983dbdefcf784ec1716f184df3b8ff11c014c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Time zones: `timezone` and `circleTimezone` on a campaign's plan, and `PUT /me/timezone` for the zone somebody sees times in. `st-campaign-card` takes `time-zone`, for a reader who chose one other than their browser's.

## 3.6.0

### Minor Changes

- [#414](https://github.com/kith-town/kith-town/pull/414) [`147c0bc`](https://github.com/kith-town/kith-town/commit/147c0bc10b9b4ad2f51f37e5d74a15142f606d16) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A campaign's name and GM live on Kith.town. `siteCampaignChanged` on the client sends a rename or a hand-over made on a game site, before the site changes its own copy. A `KithSite` entrypoint has one more call to answer, `renamed`: a campaign it is linked to has a new name (`renamedOf` checks what is sent). Its `seated` answers `several` when more than one game there is linked to the campaign.

- [#416](https://github.com/kith-town/kith-town/pull/416) [`ef9d9f2`](https://github.com/kith-town/kith-town/commit/ef9d9f2af4420f012613c200192ef83e60a46d94) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The Kith.town API's types know a campaign's closing time (`durationMinutes`, `usualMinutes`), a date poll's days with their own hours (`slots`), and where a session may meet (`/campaigns/{id}/places`, `voiceChannelId`).

- [#418](https://github.com/kith-town/kith-town/pull/418) [`e2aa3b1`](https://github.com/kith-town/kith-town/commit/e2aa3b101485cf042f8bb89f604bd9ad0b39fae0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The API's survey templates, as types: `GET` and `POST /v1/me/survey-templates`, and `PUT` and `DELETE /v1/me/survey-templates/{id}`. Kith.town's own Session Zero Checklist is among them.

## 3.5.0

### Minor Changes

- [#410](https://github.com/kith-town/kith-town/pull/410) [`548ec55`](https://github.com/kith-town/kith-town/commit/548ec55abf05f86e2da9f57dc4e09010e2ff0d58) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Staging: with `site.staging`, `deployPreset` builds and deploys the site's `env.staging` when `TARGET=staging`, on a database of its own, and refuses rather than fall back to production. `site.builtConfig` makes a deploy check which Worker the build is for. A build that sets `KITH_ORIGIN` links to that Kith.town (`KITH_SITE`) instead of the live one. `postToWebhook`, and `createRelay`'s `webhook`, send every post of a staging bot to one channel.

## 3.4.0

### Minor Changes

- [#406](https://github.com/kith-town/kith-town/pull/406) [`6d42ea9`](https://github.com/kith-town/kith-town/commit/6d42ea9eb99a2148fcd6901fb132226f5bf46351) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The Kith.town section on a game site says how the next session really stands: "On now", locked in, on hold, or called off, that silence counts as In where it does, and why there is nothing to show (`waiting`). `managedTable` never offers a called-off session as the next one, sends the campaign's GM (its new `gm`) to the page where they schedule, and reads Kith.town once instead of twice; `readManagedTable` and `readKithTable` also say whether Kith.town refused or is away. The read is now `GET /campaigns/{id}/table`: a site that watched for a 404 on `/campaigns/{id}` to learn that somebody has no seat asks `readKithTable` for `'refused'` instead.

- [#405](https://github.com/kith-town/kith-town/pull/405) [`7742f90`](https://github.com/kith-town/kith-town/commit/7742f90a7b088177ead9493398ce4a6c32025a64) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `/v1`'s `Circle` says whether its time zone was chosen (`timezoneSet`), `POST /circles` takes a `timezone`, and `PUT /circles/{id}/settings/{key}` takes `onlyIfUnset`. A circle made without one keeps the default until its owner next uses Kith.town in a browser.

- [#400](https://github.com/kith-town/kith-town/pull/400) [`b8554b0`](https://github.com/kith-town/kith-town/commit/b8554b02980c81463198b41944f988ce6fff993d) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A game site's `KithSite` entrypoint has one more call to answer, `shown`: Kith.town says a campaign it is linked to is hidden with its GM's switched off account, or shown again (`shownOf` checks what is sent). `siteCampaignGone` on the client tells Kith.town that a site's campaign was deleted, so the one that stood for it goes too, or its GM is asked.

- [#404](https://github.com/kith-town/kith-town/pull/404) [`4ecc69a`](https://github.com/kith-town/kith-town/commit/4ecc69a0dde36bc6649f997ecb30208a9dedf9e6) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `SiteSession` says whether the person runs a table (`runsTable`) and how many circles they run (`circlesRun`).

### Patch Changes

- [#402](https://github.com/kith-town/kith-town/pull/402) [`3d3ffad`](https://github.com/kith-town/kith-town/commit/3d3ffade194e223473b37ec8f6eb9274a0459724) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `POST /v1/campaigns/{id}/sessions` also takes a named session, a Session 0, for a campaign that hasn't started yet.

## 3.3.0

### Patch Changes

- [#397](https://github.com/kith-town/kith-town/pull/397) [`f6998b0`](https://github.com/kith-town/kith-town/commit/f6998b0161a8eb217f8992b5ee237b7327bdc7e5) Thanks [@alxjrvs](https://github.com/alxjrvs)! - "Campaign" where Kith.town's words said "table": the API's descriptions, and the reminders `privacyBasics` names.

- [#399](https://github.com/kith-town/kith-town/pull/399) [`8f1f448`](https://github.com/kith-town/kith-town/commit/8f1f44891925d77d45c2f63420ae289ead0c74df) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `longDay` in core writes a day one way on every site ("22 December 2026"). The sign-in form, the campaign layout and the sheet fill their column. The "Run on Kith.town" link reads in the words' own colour. Curly apostrophes, and "campaign" for "table", in the words people read.

## 3.2.0

### Minor Changes

- [#391](https://github.com/kith-town/kith-town/pull/391) [`b6d096d`](https://github.com/kith-town/kith-town/commit/b6d096de79bc928a15d2bbfa013de98df54a8248) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A seat on Kith.town holds a character's name and the link to its sheet, and no longer a description: `Seat.description` is gone, and saving a character takes only `name` and `sheetUrl`.

- [#390](https://github.com/kith-town/kith-town/pull/390) [`69878a6`](https://github.com/kith-town/kith-town/commit/69878a6b47deb2c114b9588b368370a653875ca6) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `forgetKithCharacters` in `kithtown/kith/worker`: before a site deletes an account, that person's characters from the site go from their Kith.town seats too. Their seats stay, and so do characters from another site.

## 3.1.0

### Minor Changes

- [#385](https://github.com/kith-town/kith-town/pull/385) [`004a4cc`](https://github.com/kith-town/kith-town/commit/004a4cc0d5e78d7375fe038f43675689950fa77b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kith.town's contract gains `POST /v1/campaigns/{id}/sessions`, which adds one session to a running table by hand (a Session 0, a special, an irregular evening), and a table's record gives each session's `title`.

- [#386](https://github.com/kith-town/kith-town/pull/386) [`b514547`](https://github.com/kith-town/kith-town/commit/b5145473295f1bd4f1dab9fb4bdbe93e4e626687) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `SiteSession` says whether the person has a Discord (`discord`), and `Person.id` is described as Kith.town's own id for somebody, which is not always their Discord id.

## 3.0.0

### Minor Changes

- [#379](https://github.com/kith-town/kith-town/pull/379) [`206e530`](https://github.com/kith-town/kith-town/commit/206e5308203792971c9e190fa311cd7e67c4fce3) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `kithtown/client/testing`: `fakeKith()`, a KithGateway binding for a site's tests, with one table, its people and a session to come, every answer in the contract's shape. `state` takes Kith down, hides the table or drops its channel, and keeps what the site asked.

## 2.27.0

### Patch Changes

- [#347](https://github.com/kith-town/kith-town/pull/347) [`323d778`](https://github.com/kith-town/kith-town/commit/323d778b298a92b3c1a700a6fad4e8bd2282c0bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - docs: the framework is the Kith Framework; Kith.town is the site, the campaign hub at kith.town. Package descriptions, READMEs and a new site's README and AGENTS.md say so. Changelogs drop the empty entries every fixed-group release left behind.

## 2.25.0

### Patch Changes

- [#326](https://github.com/kith-town/kith-town/pull/326) [`2bbab9b`](https://github.com/kith-town/kith-town/commit/2bbab9b8fe99240eb1d5f017d29d8b0d900c0b60) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A person without Discord can be one and the same on Kith and its sites. With the new `handOff.centralNames`, a site names an account tied to a Kith account with no Discord `account:<Kith account id>` to the rooms, as Kith does (`personOfAccount`), and such a tie never moves; unset, nothing changes. Turning it on renames accounts already tied that way, so a site checks none has saved anything first. `kithtown/worker/kith` adds `KITH_PERSON`, `isKithPerson` and `kithNames` (Kith's name for a person, then the older names it sends as `aliases`), and `provisionInput` and `adoptInput` take such a person and their aliases given `withoutDiscord` (unset, still only a Discord id). `kithtown/worker/auth` adds `accountIdOfPerson` (the account any of a person's names signs in to) and `accountForPerson` (found, or made ahead as their first visit would make it, with the rooms' name for it); both take the site's `handOff` and refuse without `centralNames`.

## 2.24.0

### Minor Changes

- [#323](https://github.com/kith-town/kith-town/pull/323) [`4ed2380`](https://github.com/kith-town/kith-town/commit/4ed23801ff7d0b3fa35a0ead3fbdbb6bea5b1d10) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kith's /v1 contract gains email reminders (`GET`/`PUT /me/email-reminders`, off by default) and an `answer` Inbox item: a running table's session today, from its day-of reminder on, that you haven't said you can't make.

## 2.21.0

### Minor Changes

- [#296](https://github.com/kith-town/kith-town/pull/296) [`7d15584`](https://github.com/kith-town/kith-town/commit/7d1558426528d21c8e0faf42b96fb38263eafb15) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kith has two roles, GM and player. A circle is run by its GM (its owner) and a table by its GMs. New `GET /circles/{id}/people` answers the circle's GM and everybody at its tables (`CirclePeople`). `GET /circles/{id}/organisers` is deprecated: it still answers its old shape, with no organisers and its people as candidates; its `PUT` and `DELETE` are deprecated and always answer 409.

- [#270](https://github.com/kith-town/kith-town/pull/270) [`7666098`](https://github.com/kith-town/kith-town/commit/766609802e4f443bcf0dd96fd2966ff6e32d243f) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kith's `/v1` contract gains `PUT /campaigns/{id}/seat`: a linked game site's own invite, followed there, takes a player's seat at its Kith table, through the site's gateway only, and the client's `seat(campaignId)` calls it.

## 2.20.0

### Minor Changes

- [#260](https://github.com/kith-town/kith-town/pull/260) [`b7fd69e`](https://github.com/kith-town/kith-town/commit/b7fd69eed81714f6ac212feda51680e45fffb264) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kith's `/v1` contract gains table invite links: `GET`/`POST /campaigns/{id}/invite` (read or replace a table's link, for whoever runs it), `GET /invites/{code}` (the table a link seats you at) and `POST /invites/{code}` (take a player's seat).

## 2.19.0

### Minor Changes

- [#285](https://github.com/kith-town/kith-town/pull/285) [`46fe614`](https://github.com/kith-town/kith-town/commit/46fe614f8fc517834aae6cd1839a7111a9abce6a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `siteCampaign({ siteCampaignId, name })`: through KithGateway, as the GM who made it, a campaign made on a game site gets its Kith side (a table in the GM's own circle, linked to the site's campaign once they have signed in to Kith). Asked again for the same campaign, the same table.

### Patch Changes

- [#286](https://github.com/kith-town/kith-town/pull/286) [`747b5de`](https://github.com/kith-town/kith-town/commit/747b5def0b0dbb73b1472ad1fcb72bf8d91590da) Thanks [@alxjrvs](https://github.com/alxjrvs)! - User-facing words say "Kith.town", never bare "Kith".

## 2.18.0

### Minor Changes

- [#273](https://github.com/kith-town/kith-town/pull/273) [`8c78ab8`](https://github.com/kith-town/kith-town/commit/8c78ab8b068ec8cd8e96fe61d4276513f09edf3c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `POST /v1/feedback`: Kith's Suggest or report, filed within the hour as a public GitHub issue with no name on it.

- [#277](https://github.com/kith-town/kith-town/pull/277) [`995ff05`](https://github.com/kith-town/kith-town/commit/995ff05cf149968f613aa9170b9bfbf23c1571b6) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `PUT /v1/campaigns/{id}/circle` moves a table to another circle you run while it is being set up: before anybody signs up, and before it has sessions or a poll.

## 2.17.0

### Minor Changes

- [#271](https://github.com/kith-town/kith-town/pull/271) [`ba11119`](https://github.com/kith-town/kith-town/commit/ba11119a36cb80e9213886fe5074fb7bc035dfb7) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `memberCampaign(table)` (from `@kithtown/ui/campaign-card` and its React wrapper) turns the `ManagedTable` a game site reads from Kith into the member card's `campaign`, in the browser where the card renders (its module defines the element, so a Worker hands the table through rather than importing it), so SalvageUnion.io and Duality Town fill the Kith section the same way. The member card takes a `tally` when it has no names, and a channel with no name (it says `channel-name-label`). `ManagedTable` gains `upcoming`, the sessions after the next one (up to `MANAGED_UPCOMING`, 3).

## 2.14.0

### Minor Changes

- [#255](https://github.com/kith-town/kith-town/pull/255) [`f40d574`](https://github.com/kith-town/kith-town/commit/f40d574a2841f80a30ef1b31aacfb86cf5bd2c75) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-campaign-card`: one campaign as a card that links to it, drawn from Kith.town's public directory entry (no people's names), with React, Vue and Astro wrappers. It never fetches. `variant="member"` adds a `member` slot. The client learns `GET /directory/campaigns/{slug}`.

## 2.9.0

### Minor Changes

- [#205](https://github.com/kith-town/kith-town/pull/205) [`afac9c7`](https://github.com/kith-town/kith-town/commit/afac9c7e9bb413dd217a2ca2d2bc8b1e6b92e4f5) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kith's /v1 contract: making a table (`POST /circles/{id}/campaigns`) takes `alsoOn` (`salvageunion` or `duality-town`) to make it on that game site too, and answers `also` with the page made there or why it wasn't.

## 2.4.0

### Minor Changes

- [#192](https://github.com/kith-town/kith-town/pull/192) [`6120a9a`](https://github.com/kith-town/kith-town/commit/6120a9a3ca2672e44a7e2aac20f236061a5aae57) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `KithClient.character(slug, { name, sheetUrl?, description? })` puts the person's own character on a campaign whose roster they play on (`PUT /homes/{slug}/character`), so a linked game site can show a seated player's character on Kith.

## 2.2.0

### Minor Changes

- [#185](https://github.com/kith-town/kith-town/pull/185) [`4209e68`](https://github.com/kith-town/kith-town/commit/4209e680176900502377c6c114e8df5e723c5824) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `managedTable` now carries the campaign's Discord channel (`channel`, parsed by the new `kithChannel`) and its last `MANAGED_RECENT` sessions with their recaps (`recent`), so a linked game site can bind the channel and show what happened last time.

## 2.1.0

### Minor Changes

- [#176](https://github.com/kith-town/kith-town/pull/176) [`8026591`](https://github.com/kith-town/kith-town/commit/8026591c58a2658d960b6b6c223c7a5a2ac76409) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `client.stop(slug)` presses a game's stop sign on Kith, so a game site's Worker can send its table's stop sign through KithGateway: Kith records it, posts the alert in the game's Discord channel and tells whoever runs it.

- [#175](https://github.com/kith-town/kith-town/pull/175) [`cf51d1c`](https://github.com/kith-town/kith-town/commit/cf51d1c96448a3efb32ced17602d7a30c72be78a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kith's roster and People answers say who is a ghost (`ghost`) and who is a bot (`bot`), and a roster `PUT` takes `ghost` to set it.

- [#171](https://github.com/kith-town/kith-town/pull/171) [`bfedb30`](https://github.com/kith-town/kith-town/commit/bfedb305b44f5a265e6ce2c59ae04e53c30be732) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The v1 contract gains a circle's Discord server parts (`GET /circles/{id}/server`) and a people search (`GET /circles/{id}/server/people`), and circle settings name their kind as `channel`, `role` or `person` where the value is a Discord id.

### Patch Changes

- [#174](https://github.com/kith-town/kith-town/pull/174) [`a342884`](https://github.com/kith-town/kith-town/commit/a34288470719ae74935a2ae050e8e05031fcbba8) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The stop sign's route now says what Kith does: the alert in the game's Discord never names who pressed it; only the organiser is told.

## 2.0.0

### Major Changes

- [#160](https://github.com/kith-town/kith-town/pull/160) [`a0d4ca3`](https://github.com/kith-town/kith-town/commit/a0d4ca36e4ec03d77d85a72307671386071927bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SRD.town is now Kith.town. Every package moves to a new name: `srdtown` is now `kithtown`, `@srdtown/*` is `@kithtown/*`, and `@srdtown/kith` (Kith's /v1 client) is `@kithtown/client`. The CLIs `srdtown-gates` and `srdtown-rules` are `kithtown-gates` and `kithtown-rules` (`kithtown gates|rules`). `<st-srdtown-stamp>` is `<st-kithtown-stamp>`, now Kith's round table and "Kith.town", linking to dev.kith.town, and the footer's `srdtown-stamp` part is `kithtown-stamp`. `/api/info.json` sends `kithtown: { compat }`; `parseApiInfo` still reads a 1.x site's `srdTown`. The old packages are deprecated with a pointer here. To move a site: swap the dependency and imports (`srdtown/ui/button` becomes `kithtown/ui/button`), the bin names, and any `st-srdtown-stamp` tag.

## 1.3.0

### Minor Changes

- [#151](https://github.com/SRD-town/srdtown/pull/151) [`38d3eb4`](https://github.com/SRD-town/srdtown/commit/38d3eb4073f6c3f141bd16b5a9527524be76f956) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `GET /me/data` (`YourData`): everything Kith holds about you as one JSON file, less your credentials. kith.town only.

- [#146](https://github.com/SRD-town/srdtown/pull/146) [`54c93cd`](https://github.com/SRD-town/srdtown/commit/54c93cd08c2e186092c2ff50ba8bf4cb9061a399) Thanks [@alxjrvs](https://github.com/alxjrvs)! - API tokens: `GET`/`POST /me/tokens` and `DELETE /me/tokens/{id}` (kith.town only), with `ApiToken`, `ApiTokens` and `MadeToken`. `api.kith.town/v1` takes them as `Authorization: Bearer`; `kithClient({ baseUrl: 'https://api.kith.town/v1', headers: { authorization: 'Bearer …' } })` calls it.

- [#139](https://github.com/SRD-town/srdtown/pull/139) [`0224663`](https://github.com/SRD-town/srdtown/commit/0224663eb2c59b6c596ee5cf4f6e4c8d841712e0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The contract gains a table's Campaign tab: `GET /campaigns/{id}/plan`, `PATCH /campaigns/{id}` and `POST /campaigns/{id}/transition`, with the `CampaignPlan` schema.

- [#139](https://github.com/SRD-town/srdtown/pull/139) [`0224663`](https://github.com/SRD-town/srdtown/commit/0224663eb2c59b6c596ee5cf4f6e4c8d841712e0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The contract gains a circle's own administration: `GET /circles/{id}/settings` and `PUT /circles/{id}/settings/{key}`, `GET /circles/{id}/changes`, `GET /circles/{id}/signups`, and `GET /circles/{id}/door`, with the `CircleSetting`, `CircleChange`, `DoorEntry` and `SignupFunnel` schemas.

- [#139](https://github.com/SRD-town/srdtown/pull/139) [`0224663`](https://github.com/SRD-town/srdtown/commit/0224663eb2c59b6c596ee5cf4f6e4c8d841712e0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The contract gains making things in a circle you run: `POST /circles/{id}/campaigns` (a new table), and its games at `GET`/`POST /circles/{id}/games` and `PUT`/`DELETE /circles/{id}/games/{gameId}`, with the `CircleGame` schema.

- [#135](https://github.com/SRD-town/srdtown/pull/135) [`b40895d`](https://github.com/SRD-town/srdtown/commit/b40895d9813c111eb5ac5884bd7b9267d2477e1b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The contract gains the Circle page's routes: `GET /circles/{id}/organisers`, and `PUT` and `DELETE /circles/{id}/organisers/{userId}`, with the `CircleOrganisers` schema.

- [#152](https://github.com/SRD-town/srdtown/pull/152) [`a77108b`](https://github.com/SRD-town/srdtown/commit/a77108bc693d757c154ce840aac6de19862f74da) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `GET /circle-pages/{slug}` (`CirclePage`): a circle's public page, with the games of it you may see and a count of the rest. A test circle has none.

- [#143](https://github.com/SRD-town/srdtown/pull/143) [`be546bc`](https://github.com/SRD-town/srdtown/commit/be546bccb36594c4c61e8636c54e80caf43c310a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A circle can be a test circle: `Circle` gains `staging`, and `PUT /circles/{id}/staging` sets it before any of its tables has anything scheduled.

- [#139](https://github.com/SRD-town/srdtown/pull/139) [`0224663`](https://github.com/SRD-town/srdtown/commit/0224663eb2c59b6c596ee5cf4f6e4c8d841712e0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A table's record carries how its sessions have moved and confirmed (`schedule`), and an answer at the door names the tables that keep a turned-away place (`kept`).

- [#144](https://github.com/SRD-town/srdtown/pull/144) [`a24f96c`](https://github.com/SRD-town/srdtown/commit/a24f96c812acc3b23c672f0eccc799c8ec738aae) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A door request per person and circle: `Listing` gains `invite` (the invite to that game's own server, while a request waits there), and `PUT /door/{id}` takes an optional `circleId`.

- [#145](https://github.com/SRD-town/srdtown/pull/145) [`4ec7af6`](https://github.com/SRD-town/srdtown/commit/4ec7af6675b7cc753f1139b09c06b61d3db8b06f) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `kithGateway(binding, viewer?)`: Kith's `/v1` through the KithGateway service binding, for a sister site's Worker, as the person it signed in with Discord. `KITH_VIEWER_HEADER` names the header it sends.

- [#147](https://github.com/SRD-town/srdtown/pull/147) [`57f67ea`](https://github.com/SRD-town/srdtown/commit/57f67eaa8788be64f5f5a10aa89a2f3efc115e0a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Open sign-up: `POST /circles` starts a circle and `GET /circles/{id}/connect` is where to add Kith's bot to its server; `Circle` gains `connected`, and `Listing` gains `circle`, since the hub lists every circle's tables.

- [#150](https://github.com/SRD-town/srdtown/pull/150) [`f064e0a`](https://github.com/SRD-town/srdtown/commit/f064e0afd229b293d61f6c43a3b5d24f4356419b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `GET /me/people` (`PeopleAtYourTables`, `PersonAtYourTables`): everybody at the tables you run, with their tables, attendance, last "out", DM state and characters.

- [#139](https://github.com/SRD-town/srdtown/pull/139) [`0224663`](https://github.com/SRD-town/srdtown/commit/0224663eb2c59b6c596ee5cf4f6e4c8d841712e0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The contract gains a table's Record tab: `GET /campaigns/{id}/record`, with the `CampaignRecord` schema.

- [#149](https://github.com/SRD-town/srdtown/pull/149) [`8aa6e4c`](https://github.com/SRD-town/srdtown/commit/8aa6e4c09e174f3546cb0ac1cfd19edd4fbba897) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Per-table reminders: `CampaignPlan` gains `dayOfHour`, `circleDayOfHour`, `playerDms` and `publicFeed`, and `CampaignEdit` takes `dayOfHour` and `playerDms`. `GET`/`PUT /me/dms` (`BotDms`) is whether the bot may DM you about the tables you play at.

- [#139](https://github.com/SRD-town/srdtown/pull/139) [`0224663`](https://github.com/SRD-town/srdtown/commit/0224663eb2c59b6c596ee5cf4f6e4c8d841712e0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The contract gains a table's Roster tab: `GET /campaigns/{id}/members`, and `PUT` and `DELETE /campaigns/{id}/members/{userId}`, with the `RosterMembers` schema.

- [#139](https://github.com/SRD-town/srdtown/pull/139) [`0224663`](https://github.com/SRD-town/srdtown/commit/0224663eb2c59b6c596ee5cf4f6e4c8d841712e0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The contract gains a session's own actions, for whoever runs its table: `GET /sessions/{id}/plan`, `POST /sessions/{id}/poll`, `POST /sessions/{id}/lock` and `POST /sessions/{id}/cancel`, with the `SessionPlan` schema.

- [#139](https://github.com/SRD-town/srdtown/pull/139) [`0224663`](https://github.com/SRD-town/srdtown/commit/0224663eb2c59b6c596ee5cf4f6e4c8d841712e0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - An inbox stop sign carries whether its alert reached anybody (`delivery`: posted, unconfirmed, emailed, the last error), and `kept` names only the tables the person answering may see, counting the rest.

- [#148](https://github.com/SRD-town/srdtown/pull/148) [`3415d84`](https://github.com/SRD-town/srdtown/commit/3415d840683d4eb507206fb479bd163b9b53f33e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Private surveys: `GET`/`POST /campaigns/{id}/surveys` and `POST /surveys/{id}/close` for whoever runs a table, `GET /surveys/{id}` and `PUT /surveys/{id}/answers` for its players, with `SurveyQuestion`, `SurveyResult`, `TableSurveys` and `MySurvey`. The Inbox gains a `survey` item.

- [#134](https://github.com/SRD-town/srdtown/pull/134) [`1cd986b`](https://github.com/SRD-town/srdtown/commit/1cd986b1bf5c09027cb07066defe4023444a3472) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `GET /me/tables`, the tables you may run; `GET` and `PUT /campaigns/{id}/words`, what a table's page says about it (tagline, system, pitch, image, crest, sound); and `POST /campaigns/{id}/media`, an upload for it. `/copy` now serves the site's own words from Kith's code.

- [#139](https://github.com/SRD-town/srdtown/pull/139) [`0224663`](https://github.com/SRD-town/srdtown/commit/0224663eb2c59b6c596ee5cf4f6e4c8d841712e0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The contract gains the writes the console made for the site: `PUT /tables/{kind}/{id}/listing`, `POST /tables/{kind}/{id}/links` and `DELETE /tables/{kind}/{id}/links/{linkId}`, `PUT` and `DELETE /tables/{kind}/{id}/pages/{slug}`, `POST /campaigns/{id}/poll` (a forming table's date poll) and `PATCH /circles/{id}/games/{gameId}/catalog`. `CatalogEntry` gains `circleId`.

- [#154](https://github.com/SRD-town/srdtown/pull/154) [`e889798`](https://github.com/SRD-town/srdtown/commit/e8897987023512aba4c0e64baeb814de8a75c450) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Managed tables, the kit's half: `<st-managed-by>` (where a game site's table is run on Kith, or an invitation to run it there) and `<st-managed-panel>` (the table on Kith: its name, when it next plays, a line of facts, the player's buttons), with React, Vue, Astro and Svelte wrappers; and in `@srdtown/kith`, `managedTable` (what the panel shows, read through KithGateway, `null` when Kith has no such table or can't be reached), `kithCampaignId` (a pasted kith.town table link to its id) and `kithCampaignUrl`.

### Patch Changes

- [#132](https://github.com/SRD-town/srdtown/pull/132) [`47ccab2`](https://github.com/SRD-town/srdtown/commit/47ccab2543429e9ccf67118c15f8593c0202eaed) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Point the repository links at the new GitHub home, SRD-town/srdtown.

## 1.1.0

### Minor Changes

- [#126](https://github.com/jrvs-works/srdtown/pull/126) [`48604fd`](https://github.com/jrvs-works/srdtown/commit/48604fd53d53c57582bedbec5d277fdc178bc37e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Adds Kith's inbox to the contract: `GET /me/inbox` (evenings on hold, people at the door, recaps due, stop signs and suggestions) and the answers it gives in place (`POST /sessions/{id}/gm-call`, `PUT /door/{id}`, `POST /sessions/{id}/recap`, `PUT /suggestions/{id}`). Agenda entries gain `circleId` and `role`.

### Patch Changes

- [#125](https://github.com/jrvs-works/srdtown/pull/125) [`69c7013`](https://github.com/jrvs-works/srdtown/commit/69c701371d568a1350548a0dc5f4598f18acade2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The kit's name in the READMEs is now SRD.town. Package names stay `@srdtown/*`.

## 1.0.0

### Major Changes

- [#111](https://github.com/jrvs-works/srdtown/pull/111) [`0a96b77`](https://github.com/jrvs-works/srdtown/commit/0a96b77fdfa185fc998b4e854b66130f9eb2190b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SrdTown 1.0. The Stage 1 exit check passed: SalvageUnion.io and Duality Town run on the kit with builds identical to before it. From 1.0 on, the packages follow semver, so a breaking change needs a major version and sites can take minor and patch updates automatically. No code changes in this release.

## 0.30.0

### Minor Changes

- [#115](https://github.com/jrvs-works/srdtown/pull/115) [`7b486c6`](https://github.com/jrvs-works/srdtown/commit/7b486c67d052d4bbef8f486ec10c308bc4623bf6) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kith runs campaigns only: the game-day routes (`/game-days`, `/game-days/{id}`, `/game-days/{id}/interest`, `/game-days/{id}/seat`) and the `GameDay` and `BoardHome` types are gone, a listing's and a home base's `kind` is only `campaign`, and sessions and agenda rows no longer carry `gameDayId`.

## 0.29.0

### Minor Changes

- [#105](https://github.com/jrvs-works/srdtown/pull/105) [`46c05a0`](https://github.com/jrvs-works/srdtown/commit/46c05a0d7b9a2a721f4cb09175decc97e7b93106) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `@srdtown/kith` is public: Kith's `/v1` contract (`openapi.json`), the types of every answer, and `kithClient`, a typed client that throws a `KithError` for every refusal.
