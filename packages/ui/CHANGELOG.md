# @kithtown/ui

## 5.5.0

### Minor Changes

- [#563](https://github.com/kith-town/kith-town/pull/563) [`46d169f`](https://github.com/kith-town/kith-town/commit/46d169f97f758fa641afa67d53e1e824e16bacba) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A game site can answer `KithSite.characters`: who plays which character on a linked campaign, asked each time Kith.town shows them, so none is copied and none can be out of date. `charactersOf` checks what it is asked. A site with it needs no `syncKithSeat`. Where a site can't say, a seat and a wiki page have `characterAway`, the site's name, and `<st-wiki>` says the character couldn't be loaded.

- [#560](https://github.com/kith-town/kith-town/pull/560) [`6e0afb4`](https://github.com/kith-town/kith-town/commit/6e0afb422de73ed47231a0f4e29abba6e82cd7f4) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The shared text is shorter and plainer: the Kith.town tab, the link dialog, Safety, the stop sign, sign-in and sign-out, the empty and offline states, the account emails and the privacy page's shared sections. A site whose tests look for the old words changes them. `readReleaseNotes` takes `titles: false`, which leaves out the changes from before the first release note, and `words`, which rewords or drops one already merged. A how-to topic's `lede` can be empty.

- [#562](https://github.com/kith-town/kith-town/pull/562) [`04b34de`](https://github.com/kith-town/kith-town/commit/04b34de468d5b803a60c8680a633fe75e21298c3) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-campaign-people>` puts each player's character first and the player's name under it, with "No character yet" (`no-character-label`) for a player without one. `<st-wiki>` says the same on the page of a player who has no character, which Kith.town now marks with `noCharacter`.

### Patch Changes

- Updated dependencies [[`46d169f`](https://github.com/kith-town/kith-town/commit/46d169f97f758fa641afa67d53e1e824e16bacba), [`6e0afb4`](https://github.com/kith-town/kith-town/commit/6e0afb422de73ed47231a0f4e29abba6e82cd7f4), [`04b34de`](https://github.com/kith-town/kith-town/commit/04b34de468d5b803a60c8680a633fe75e21298c3)]:
  - @kithtown/core@5.5.0

## 5.3.0

### Minor Changes

- [#556](https://github.com/kith-town/kith-town/pull/556) [`26438d8`](https://github.com/kith-town/kith-town/commit/26438d845edd3617766d03df721033b9a48f2866) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A session's note from its GM ("Level up before Saturday"): `note` on an agenda entry, a session and the rows of a campaign's plan, and shown by `<st-campaign-card variant="member">` under the next session (part `note`), with nothing for a site to do. Kith.town's API: `PUT /sessions/{id}/note` writes it; `backOn` on a listing, a plan and `POST /campaigns/{id}/transition` is the day a break ends by itself, which `PUT /campaigns/{id}/back-on` changes; `GET` and `POST /campaigns/{id}/skip` call off every session in a range of dates.

- [#551](https://github.com/kith-town/kith-town/pull/551) [`2d05048`](https://github.com/kith-town/kith-town/commit/2d0504886d8bcb35d407378a6bcc7bf6ba35e3e9) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A campaign's Kith.town wiki on a game site, to read and to write. `<st-wiki>` (`kithtown/kith/ui/wiki`) draws all of it: pages by kind, search, links, GM notes, pictures, history and the editor. Its `door` is `wikiDoor(url)`, which the site's Worker answers with `answerKithWiki` (`kithtown/kith/worker`). `startWikiPage` begins a page from something the site has, like an NPC. The client has the wiki's calls, and `fakeKith` keeps one.
  
  `signOutHere` now also warns of a wiki page that isn't saved yet, and removes it.

### Patch Changes

- [#554](https://github.com/kith-town/kith-town/pull/554) [`c04da94`](https://github.com/kith-town/kith-town/commit/c04da94b048fb0af0445b119077874233ffa22ea) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A wiki page filled in with `startWikiPage` by somebody who is not the campaign's GM on Kith.town says that everybody will read it.

- [#553](https://github.com/kith-town/kith-town/pull/553) [`a0abf92`](https://github.com/kith-town/kith-town/commit/a0abf926582fbbd0b316eda9135720794b58d075) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `startWikiPage` fills a page in again from what the site has now, unless somebody has written in it since.
- Updated dependencies [[`2d05048`](https://github.com/kith-town/kith-town/commit/2d0504886d8bcb35d407378a6bcc7bf6ba35e3e9)]:
  - @kithtown/core@5.3.0

## 5.2.0

### Minor Changes

- [#542](https://github.com/kith-town/kith-town/pull/542) [`0b813c2`](https://github.com/kith-town/kith-town/commit/0b813c2995c56020ad99f27ef58294421265adb7) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-safety>`: each code of conduct is a box of its own, always open: the GM's general one, then the game-specific one. One nobody has written has no box.

- [#544](https://github.com/kith-town/kith-town/pull/544) [`aa94071`](https://github.com/kith-town/kith-town/commit/aa940714e711db63057408c801e2c99f3782314b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Four fixes from Kith.town's polish audit. `<st-campaign-row>` says how many seats are open in words under its squares (`seat-label`, `seats-label`, `full-label`). `<st-campaign-card>` and `<st-campaign-row>` take a `heading-level`, so a page's headings skip none. `<st-safety>`'s and `<st-field>`'s fields stand on `--st-field-ground` where a site sets it, and Safety's labels are the size of a form's. The "How to use" index's boxes use `--st-radius-lg`, the corner of a box, not a button's.
  
  Two from Duality.town's. `readerDay` writes a calendar day in the reader's own order, for a page drawn in their browser; `longDay` stays for a page built ahead. `<st-search>` draws its focus ring inside its field, where no box around it can cut it off.
  
  One from SalvageUnion.io's. A "How to use" topic comes in two pieces too, for a page with a side of its own: `howToArticleHtml` for the page and `howToNavHtml` for the side, where it wears the side's roles (`how-to.css`).

### Patch Changes

- [#547](https://github.com/kith-town/kith-town/pull/547) [`0864696`](https://github.com/kith-town/kith-town/commit/0864696260a86d8b651ff65aa31170dd997f1362) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Players can add their own recap of a session on Kith.town. Each recap says whether a player wrote it (`byPlayer`) and whether it is the reader's own (`mine`), and `<st-campaign-card>` shows the GM's where there is one. The contract has the campaign wiki's routes, for kith.town alone.

- [#546](https://github.com/kith-town/kith-town/pull/546) [`9398e54`](https://github.com/kith-town/kith-town/commit/9398e541d3b80a47228001c8c47b4ee504d890b1) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-share>` draws an answer that can't be taken in the muted text color at full strength, so the reason under it can be read. It was faded to 55%.
- Updated dependencies [[`aa94071`](https://github.com/kith-town/kith-town/commit/aa940714e711db63057408c801e2c99f3782314b)]:
  - @kithtown/core@5.2.0

## 5.1.0

### Minor Changes

- [#539](https://github.com/kith-town/kith-town/pull/539) [`529bcda`](https://github.com/kith-town/kith-town/commit/529bcda1695b68ee4e2e48590597b16109de3518) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-safety>`: a GM edits a line or veil, or makes it the other kind, and puts back one just removed; anybody adds one in a single step, with common ones to start from; and the list is read again every minute, so a change made on Kith.town or a game site shows on the others. New `change` in `SafetyChange`, `changeLine` on the client, and `conduct` and `box` slots for a site's own.

### Patch Changes

- Updated dependencies [[`529bcda`](https://github.com/kith-town/kith-town/commit/529bcda1695b68ee4e2e48590597b16109de3518)]:
  - @kithtown/core@5.1.0

## 4.1.0

### Minor Changes

- [#521](https://github.com/kith-town/kith-town/pull/521) [`2f1e5e6`](https://github.com/kith-town/kith-town/commit/2f1e5e6d145467a08a72f17a63499a9939235bd0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-campaign-row>` marks a campaign its reader runs (`role: 'gm'`) with "GM", which `gm-label` renames, and its React wrapper takes `onClick`, as the card's does.

- [#523](https://github.com/kith-town/kith-town/pull/523) [`9e39a19`](https://github.com/kith-town/kith-town/commit/9e39a19c94bf686a3476d7f31391e50f1dc90086) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-sign-in>` says what is wrong under each field, in place of the browser's own bubbles, and takes a `heading` for somebody on the way to something ("Join The Rust Road"): making an account and signing in then stand side by side. `<st-campaign-card>` tags a campaign its reader asked to join (`asked`, worded by `asked-label`). In Kith.town's API a campaign in a list says when you asked to join it (`askedAt`).

- [#535](https://github.com/kith-town/kith-town/pull/535) [`715f0ba`](https://github.com/kith-town/kith-town/commit/715f0badb297d169a041db860365bdf17f35276f) Thanks [@alxjrvs](https://github.com/alxjrvs)! - An account made with Discord or Google can add an email and password. `createAuth` answers `email/add/` (signed in just now: emails a link) and `password/add/` (the link's address and the chosen password), and `<st-sign-in view="add-password">` is the page the link opens (`password.pages.add`, by default `/add-password/`). A site's account page now says that Discord, Google and an email and password are linked on Kith.town.

- [#530](https://github.com/kith-town/kith-town/pull/530) [`4c2f776`](https://github.com/kith-town/kith-town/commit/4c2f776112b4aa72ee4b7fd6f63b08ba9f341bd3) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-dialog` has one window head and foot for every site: the heading and the close button in a 56px bar, and the `actions` buttons under a line at the foot, both always in sight while what is between them scrolls. `about` puts a line under the heading, and `back` names the step before in a button that fires `st-back` (`onStBack` in React).

### Patch Changes

- [#532](https://github.com/kith-town/kith-town/pull/532) [`17511e1`](https://github.com/kith-town/kith-town/commit/17511e13bca4b82d1924f7df1af3fa90c4452737) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-safety` stacks its cards in two columns, so a short card no longer leaves a gap under it. For whoever runs the campaign, the code of conduct comes right after the stop sign.
- Updated dependencies [[`715f0ba`](https://github.com/kith-town/kith-town/commit/715f0badb297d169a041db860365bdf17f35276f), [`cd78eda`](https://github.com/kith-town/kith-town/commit/cd78eda1c3458a330e9995aac27e42c3205df991)]:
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

- [#517](https://github.com/kith-town/kith-town/pull/517) [`be16a63`](https://github.com/kith-town/kith-town/commit/be16a6325f864ee3bd2f82d589fc214f4e80d7ba) Thanks [@alxjrvs](https://github.com/alxjrvs)! - More of what the three sites each kept a copy of, or asked for in their design audits.
  
  **To change in a site**
  
  - `<st-month>` on a phone draws a day as one button with a dot per session, and no longer the children themselves: listen for `st-pick` and list that day. A week starts on the day the reader's locale does unless `week-start` says.
  - `<st-campaign-card>` says "Signing up" only for a campaign the reader could join, then Forming, Running, On a break or Concluded; "GM:", "Full" and "Next session" replace "Run by", "Table full" and "Next game". `state` takes `HIATUS`.
  - The Stop Sign's question and the link window close with "Cancel".
  - Lantern's page, cards and lines stand further apart in both modes, with one orange in light.
  
  **New**
  
  - `<st-menu>` (a row's other actions behind "More"), `<st-band>` (one sentence and a button across the page), `<st-save-bar>` (Save with what became of it beside it), `<st-campaign-row>` (a campaign you are in, as a row).
  - `<st-data-table>`: `label` or its caption names it, and `cards` draws rows as cards on a phone. `<st-inbox-item quiet>`, its date always at the end of its line. `<st-state line>` for an empty section. `<st-search>`: `starters` before anything is typed, and a `description` on a result. `gone` and `kept` lines on `confirmDialog()`.
  - A notice closed from the keyboard, or its Undo, gives focus back to what raised it.
  - `kithtown/ui/held` with `held.css`, and `useHeldWhile` in `kithtown/ui/react/held`: a page's parts land together, four seconds at most, with ghosts in their room until then.
  - `kithtown/ui/arrive`, `kithtown/ui/stepper`, `kithtown/ui/roving`, `kithtown/ui/stuck`, and `pressable` in `kithtown/ui/focus`.
  - `kithtown/core`: `sessionDay`, `sessionHour`, `sessionWhen`, `localDay`, and a list's filter (`readListFilter`, `writeListFilter`, `hasPicked`, `holdsWords`).
  - `kithtown/astro`: `readChangelogWeeks` also gives `items` as data, and every change log leaves out a change that was taken back. `refuse.head.unique` refuses two pages with one title or description.

### Minor Changes

- [#515](https://github.com/kith-town/kith-town/pull/515) [`0d1efc7`](https://github.com/kith-town/kith-town/commit/0d1efc7352b13d486fa741a8599827c656914f50) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-ghost>`: soft bars where words will be while they load, as tall as the text around them, so nothing moves when it comes. `lines`, `heading`, or `box` for a button or a picture. It holds its space at once, shows after half a second, stands still for a reader who asked for less motion, and works on dark and light surfaces alike. `kithtown/ui/ghost.css` draws the same bars in static HTML before any script has run, and `--st-ghost-delay: 0s` lets a second wait carry on from the first.

- [#516](https://github.com/kith-town/kith-town/pull/516) [`ee1123b`](https://github.com/kith-town/kith-town/commit/ee1123b488d309408b78a9360b110a86bf40b102) Thanks [@alxjrvs](https://github.com/alxjrvs)! - More of what every site's campaign pages share is in the kit, so a site writes only its own words and calls.
  
  - `<st-split>` is the split view for any page: the name, tabs and buttons across the top, a side half that stays in view, and the page beside it. `more` ends the side half and comes after the page on a phone, and `side-waits` holds the side's room while it is read. A page that is not a campaign's uses it in place of `<st-campaign halves>`.
  - `<st-kith-tab>` is what a Kith.town tab holds, for a GM and players alike, with the GM's "Show this tab to players" switch. `KithSideReader` (`kithtown/kith/ui/side`) decides when to ask again and what an answer may replace.
  - `<st-campaign-people>` lists who runs a campaign and who is in it, for its side and its invite page.
  - `<st-first-steps>` is a short list of what to do first. Steps tick off, and the list goes away once they are all done.
  - `<st-edit-name>` is a name with a pencil: Enter saves, Escape leaves it as it was.
  - `kithPicks`, `kithCampaignName` and `pickOnKith` (`kithtown/kith/worker`) are the steps of starting a campaign with Kith.town, with one set of refusals (`KithStartRefusal`).

- [#510](https://github.com/kith-town/kith-town/pull/510) [`de1d5c3`](https://github.com/kith-town/kith-town/commit/de1d5c323ee320af318c5e29db4a338f8e6eaaa0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - - `<st-stop-sign strip>`: on a phone or tablet the stop sign stands in a solid strip along the window's foot instead of floating over the page. `--st-stop-strip` sets its height, `--st-stop-strip-ground` and `--st-stop-strip-line` its colours, and a `tools` slot holds what a site puts at its right end. Without `strip` nothing changes.
  - `<st-account-menu>` closes when the keyboard moves on past it.
  - `<st-dialog>` no longer closes on the second press of a double press on what opened it, nor does that press answer `<st-confirm>`.
  - `<st-segmented>` shows which option is picked in Windows high contrast.
  - The React, Svelte and Astro `Button` takes `expanded`, for a button that shows and hides something.
  - The API document says a player who left "deactivated" their account, as Kith.town now does.

### Patch Changes

- Updated dependencies [[`7d3f3e0`](https://github.com/kith-town/kith-town/commit/7d3f3e09f02c30d424a595f9da3baa346d9bc5d1), [`4431d00`](https://github.com/kith-town/kith-town/commit/4431d003bab5d6456e8fff62627dfbb483e4405b), [`664990e`](https://github.com/kith-town/kith-town/commit/664990e866fe5e36ae1b91b30a1873c666c0f167), [`be16a63`](https://github.com/kith-town/kith-town/commit/be16a6325f864ee3bd2f82d589fc214f4e80d7ba), [`de816f8`](https://github.com/kith-town/kith-town/commit/de816f8d2c8f453c2559933b8b2759a03bd418ee)]:
  - @kithtown/core@4.0.0

## 3.15.1

### Patch Changes

- [#495](https://github.com/kith-town/kith-town/pull/495) [`e5dd5cd`](https://github.com/kith-town/kith-town/commit/e5dd5cdcde21da4dd29de51722948efced59257e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-campaign-card variant="member">` keeps its colours in a browser without `light-dark()` (Safari before 17.5, Chrome before 123): it is dark there, as it was before it followed the page's mode.
- Updated dependencies []:
  - @kithtown/core@3.15.1

## 3.15.0

### Minor Changes

- [#493](https://github.com/kith-town/kith-town/pull/493) [`17995e6`](https://github.com/kith-town/kith-town/commit/17995e675f317e6fab69e076d833f54c555efb55) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `rolling()` (`@kithtown/ui/rolling`) holds a dice roll up for a moment: a tumbling die and "Rolling…" stand over the pressed control, moving nothing, and the promise resolves when the dice land. Drawn by the new `<st-rolling>`.

- [#492](https://github.com/kith-town/kith-town/pull/492) [`cd183d8`](https://github.com/kith-town/kith-town/commit/cd183d8e7941579e1fe077dbbd73b2542dcd898e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-campaign-card variant="member">` is a page of its own for a campaign's Kith.town tab. It follows the site's light or dark mode, through the `color-scheme` the page sets, still in Kith.town's own colours. It is always open: the fold is gone, with `closed`, `expand-label`, `collapse-label` and `st-toggle`. Where there is room, the sessions coming up and the Discord channel stand beside the next session, the recap is shown whole, and the button to Kith.town is in the header.

### Patch Changes

- Updated dependencies []:
  - @kithtown/core@3.15.0

## 3.13.0

### Minor Changes

- [#479](https://github.com/kith-town/kith-town/pull/479) [`e16d43e`](https://github.com/kith-town/kith-town/commit/e16d43e098acbe643ebbb7726f3053a010a53184) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A busy `<st-button>` keeps its width: the spinner takes the place of the words, rather than going in front of them.

- [#475](https://github.com/kith-town/kith-town/pull/475) [`f1eecc3`](https://github.com/kith-town/kith-town/commit/f1eecc306baa6bec95b2af1deadf2be5e5dd2266) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A concluded campaign says so. `managedTable` answers `concluded`, with nothing next, and `<st-campaign-card variant="member">` reads "This campaign has concluded." (`concluded-label`) instead of offering its GM a day to set. Its links also refuse a `javascript:` address with a tab or a control character hidden in it.

- [#482](https://github.com/kith-town/kith-town/pull/482) [`0c981c7`](https://github.com/kith-town/kith-town/commit/0c981c737edc78d8bef54e9a6d5baf13a1302c79) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The split view: `halves` on `st-sheet` and `st-campaign` draws them in two halves, with the pages in the header. A sheet's `stats` or a campaign's `rail` becomes a side half that stays in view beside the page, and stacks above the pages on a phone. The side half is dark unless a site sets `--st-side-ground`, `--st-side-ink` and their like, and `--st-side` sets its width. `st-campaign` also takes an `actions` slot. Off by default: a site that doesn't set `halves` sees no change.

### Patch Changes

- Updated dependencies []:
  - @kithtown/core@3.13.0

## 3.12.0

### Minor Changes

- [#463](https://github.com/kith-town/kith-town/pull/463) [`64ac40a`](https://github.com/kith-town/kith-town/commit/64ac40a44da2dbdedd1bed8b2d065f8d0d344d3b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The Kith.town section on a game site names the next session ("Session 0", "Session 12") beside who is coming: `memberCampaign` reads it from the table, as the new `sessionName`.

- [#466](https://github.com/kith-town/kith-town/pull/466) [`82ca6ac`](https://github.com/kith-town/kith-town/commit/82ca6acdaeef04a016f856a846bc34fa3ddb33e9) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-safety` is a campaign's Safety tab on a game site: what the stop sign does, its lines and veils, its codes of conduct and a suggestion box. `kithSafety` and `safetyChangeOf` (`kith/worker`) are the site's way to Kith.town for it, and `KithClient` has `lines`, `addLine`, `removeLine`, `conduct` and `suggest`.

### Patch Changes

- Updated dependencies [[`82ca6ac`](https://github.com/kith-town/kith-town/commit/82ca6acdaeef04a016f856a846bc34fa3ddb33e9)]:
  - @kithtown/core@3.12.0

## 3.11.0

### Minor Changes

- [#455](https://github.com/kith-town/kith-town/pull/455) [`faafb03`](https://github.com/kith-town/kith-town/commit/faafb03561384918fbd662ec469b9c7f59820944) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-sign-in>`'s Google and Discord buttons are each company's own: Google's light and dark button by its branding guidelines, Discord's in Blurple. They read "Sign in with Google" and "Sign in with Discord" ("Continue with …" when creating an account), and the email button beside them reads "Sign in with email". A site's own colours no longer repaint them.

### Patch Changes

- Updated dependencies []:
  - @kithtown/core@3.11.0

## 3.10.0

### Patch Changes

- Updated dependencies [[`dc3481d`](https://github.com/kith-town/kith-town/commit/dc3481d5bbbbc86d9abadc8f62849e8896f8f7a5)]:
  - @kithtown/core@3.10.0

## 3.9.0

### Minor Changes

- [#389](https://github.com/kith-town/kith-town/pull/389) [`1dc0baa`](https://github.com/kith-town/kith-town/commit/1dc0baaee309f23a24b3c5d01ae8766c86b0dd40) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-link-dialog>` (`kithtown/kith/ui/link-dialog`): what a game site asks before a player's first campaign there. It says that campaigns are kept on Kith.town, what each side keeps, and what goes if they delete their Kith.town account. Given `tables`, it also asks whether the campaign is one of the tables they already run on Kith.town; `linked` asks only that, and `away` says to wait while Kith.town isn't answering. The client's `tablesToLink()` reads those tables, and `siteCampaign` takes the picked one as `campaignId`. `<st-dialog>`'s heading is now a part (`heading`), so a site can style it.

### Patch Changes

- Updated dependencies []:
  - @kithtown/core@3.9.0

## 3.8.0

### Minor Changes

- [#442](https://github.com/kith-town/kith-town/pull/442) [`9c29921`](https://github.com/kith-town/kith-town/commit/9c29921ddfc143325c20c814146f2086d205971a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A site can call its stop sign the X Card: `x-card` on `<st-stop-sign>` and `<st-stop-notice>`, and `{ xCard: true }` after the game in the bot's stop sign words. The question credits the X-Card by John Stavropoulos.

### Patch Changes

- Updated dependencies []:
  - @kithtown/core@3.8.0

## 3.7.0

### Minor Changes

- [#426](https://github.com/kith-town/kith-town/pull/426) [`754a506`](https://github.com/kith-town/kith-town/commit/754a506d9303e429a1e6c94e38cd634a85f057da) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The public campaign card (`st-campaign-card`) shows Kith.town's lattice of seats where a campaign has no picture, wears a campaign's logo whole instead of cut to a circle, and skips "The" when it falls back to an initial. `campaign` takes two more fields for a reader you know: `lead`, the GM's name, and `mine`, which tags it "Yours". An empty `by-label` drops the Kith.town mark, which leaves room for the hour of the next session and the number of players. Its framework wrappers take `onClick`. The `member` card is unchanged.

- [#432](https://github.com/kith-town/kith-town/pull/432) [`1fc104d`](https://github.com/kith-town/kith-town/commit/1fc104db86875a831bb2b20d5aed7cb1605c4af7) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The shared campaign layout (`st-campaign`) gives its tabs a line of their own under the head, left-aligned over the section they change, instead of beside the title. A name of any length no longer moves them. A site that placed the `tabs` part itself with `flex` can drop that rule.

- [#425](https://github.com/kith-town/kith-town/pull/425) [`6b000ef`](https://github.com/kith-town/kith-town/commit/6b000ef54fb0b5e817a8e204edc6849f5471ea53) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A site's "How to use" section: `@kithtown/core/how-to` turns its topics into the section's pages (`howToIndexHtml`, `howToTopicHtml`) and checks them (`howToProblems`, `howToLinks`), with the stop sign's page written once (`stopSignTopic`) and a game site's page on Kith.town (`kithTopic`, in `@kithtown/core/kith`). `@kithtown/ui/how-to.css` is its look, which holds over a site's bare `h2`, `p` and `a` rules.

- [#428](https://github.com/kith-town/kith-town/pull/428) [`ad88e79`](https://github.com/kith-town/kith-town/commit/ad88e79315f563bea04e0d040da840ec65dc461e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Lantern, Kith.town's theme, in light mode: panels and cards are lighter than the page (`--st-raised` is `#fffdf9`), so they rise from it instead of sinking, and the line round a field is darker (`--st-line-strong` is `#8b7462`), past 3:1 on every surface. Dark is unchanged.

- [#438](https://github.com/kith-town/kith-town/pull/438) [`4037182`](https://github.com/kith-town/kith-town/commit/403718202e7f9c0040661e0a87a407ebefaa9427) Thanks [@alxjrvs](https://github.com/alxjrvs)! - One stop sign for every site, kept by Kith.town. `<st-stop-sign>` is the red round button floating at the lower left of a campaign's pages (`games` where a page is about more than one; `--st-stop-sign-lift` raises it over a bar at the foot), and `<st-stop-notice>` is the pause while it is up, with who pressed it shown to the GM alone, when they ask. `client.stop(slug, id?)` now reaches Kith.town, which refused every press sent through a site's gateway; `client.stopSign(slug)` reads the sign and `client.resume(slug, ids?)` takes it down. `kithtown/kith/worker` gains the rules a site's room keeps its copy by (`pressStop`, `liftStop`, `stopSeen`, `hearKithStop`), `tellStop`, `resumeKithStop`, and `KithSite.linked` and `KithSite.stopped`, which Kith.town calls whenever a campaign's sign goes up or comes down. `kithtown/bot/stop-sign` adds `stopResumedContent`.

- [#430](https://github.com/kith-town/kith-town/pull/430) [`34c1f8e`](https://github.com/kith-town/kith-town/commit/34c1f8e5d38265e2bd164fbefa842ad37c683624) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The kit's look for the sign-in form (`kithtown/kith/ui/sign-in.css`): "Continue with Discord" and "Continue with Google" carry each one's mark, and a line with "or" parts them from the email form when a page offers both. Markup, words and parts are unchanged.

- [#431](https://github.com/kith-town/kith-town/pull/431) [`08d983d`](https://github.com/kith-town/kith-town/commit/08d983dbdefcf784ec1716f184df3b8ff11c014c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Time zones: `timezone` and `circleTimezone` on a campaign's plan, and `PUT /me/timezone` for the zone somebody sees times in. `st-campaign-card` takes `time-zone`, for a reader who chose one other than their browser's.

### Patch Changes

- Updated dependencies [[`6b000ef`](https://github.com/kith-town/kith-town/commit/6b000ef54fb0b5e817a8e204edc6849f5471ea53)]:
  - @kithtown/core@3.7.0

## 3.5.0

### Minor Changes

- [#410](https://github.com/kith-town/kith-town/pull/410) [`548ec55`](https://github.com/kith-town/kith-town/commit/548ec55abf05f86e2da9f57dc4e09010e2ff0d58) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Staging: with `site.staging`, `deployPreset` builds and deploys the site's `env.staging` when `TARGET=staging`, on a database of its own, and refuses rather than fall back to production. `site.builtConfig` makes a deploy check which Worker the build is for. A build that sets `KITH_ORIGIN` links to that Kith.town (`KITH_SITE`) instead of the live one. `postToWebhook`, and `createRelay`'s `webhook`, send every post of a staging bot to one channel.

### Patch Changes

- Updated dependencies [[`6c6e9fa`](https://github.com/kith-town/kith-town/commit/6c6e9faae1ac1667e6880380fe74c5e17e07c6b5), [`548ec55`](https://github.com/kith-town/kith-town/commit/548ec55abf05f86e2da9f57dc4e09010e2ff0d58)]:
  - @kithtown/core@3.5.0

## 3.4.0

### Minor Changes

- [#406](https://github.com/kith-town/kith-town/pull/406) [`6d42ea9`](https://github.com/kith-town/kith-town/commit/6d42ea9eb99a2148fcd6901fb132226f5bf46351) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The Kith.town section on a game site says how the next session really stands: "On now", locked in, on hold, or called off, that silence counts as In where it does, and why there is nothing to show (`waiting`). `managedTable` never offers a called-off session as the next one, sends the campaign's GM (its new `gm`) to the page where they schedule, and reads Kith.town once instead of twice; `readManagedTable` and `readKithTable` also say whether Kith.town refused or is away. The read is now `GET /campaigns/{id}/table`: a site that watched for a 404 on `/campaigns/{id}` to learn that somebody has no seat asks `readKithTable` for `'refused'` instead.

### Patch Changes

- [#404](https://github.com/kith-town/kith-town/pull/404) [`4ecc69a`](https://github.com/kith-town/kith-town/commit/4ecc69a0dde36bc6649f997ecb30208a9dedf9e6) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-campaign-card`'s `member` variant shortens a long campaign name with "…" instead of growing wider than its page.

- [#398](https://github.com/kith-town/kith-town/pull/398) [`3f59a8c`](https://github.com/kith-town/kith-town/commit/3f59a8c16e0fa1cdcacd2e2d2c364becd7790f6e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Signing in and out across sites.
  
  - `kithSignOutHref(site, to)` (`kithtown/kith/core`): where a site that signs in through Kith.town sends the browser after signing a player out, so the Kith.town session its Discord or Google sign-in opened ends too. Go there with `location.assign` once `signOutHere` answers `signed-out`.
  - The emailed confirm and reset links carry the page the visitor was on, so an invite survives making an account.
  - `HandOffConfig.siteNames`: an email a sibling asked for names that sibling first.
  - `HandOffConfig.usernameOf`: a `claimWaiting` site hands over what was made ahead for a player on their first visit, without a second Discord sign-in.
  - "Continue with Discord" and "Continue with Google" work even where an unconfirmed sign-up is still open on the central site.

- [#405](https://github.com/kith-town/kith-town/pull/405) [`7742f90`](https://github.com/kith-town/kith-town/commit/7742f90a7b088177ead9493398ce4a6c32025a64) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Sign-in says what happened when something goes wrong. A sign-in button whose hand-back breaks is marked failed (`failedMark`) even where the site has its own sign-in page. A reset that landed but could not sign in says the password is changed. Discord, Google, the relay and the form's own request have time limits. A sign-up whose email cannot be sent says so, within the relay's limit, and can be tried again; an account confirmed meanwhile is kept. An email slow to send is never sent twice: it counts as on its way and goes on past the answer. A relayed sign-in, sign-up or reset finishes even when the site stops waiting (`relay`'s `ctx`). Twenty sign-ups an hour from one address, up from five. A session that cannot be renewed still signs in. The feedback sweep reports why GitHub refuses, and any note it deletes unfiled.
- Updated dependencies [[`3f59a8c`](https://github.com/kith-town/kith-town/commit/3f59a8c16e0fa1cdcacd2e2d2c364becd7790f6e)]:
  - @kithtown/core@3.4.0

## 3.3.0

### Patch Changes

- [#399](https://github.com/kith-town/kith-town/pull/399) [`8f1f448`](https://github.com/kith-town/kith-town/commit/8f1f44891925d77d45c2f63420ae289ead0c74df) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `longDay` in core writes a day one way on every site ("22 December 2026"). The sign-in form, the campaign layout and the sheet fill their column. The "Run on Kith.town" link reads in the words' own colour. Curly apostrophes, and "campaign" for "table", in the words people read.

- [#396](https://github.com/kith-town/kith-town/pull/396) [`804a646`](https://github.com/kith-town/kith-town/commit/804a646ded7911d9884412164398ddd0c24753e4) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The Kith.town stamp in a site's footer (`st-kithtown-stamp`) opens https://kith.town, the site, not dev.kith.town.

- [#396](https://github.com/kith-town/kith-town/pull/396) [`804a646`](https://github.com/kith-town/kith-town/commit/804a646ded7911d9884412164398ddd0c24753e4) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-theme-toggle` takes a choice made in another tab at once, so its button and the page agree.
- Updated dependencies [[`f6998b0`](https://github.com/kith-town/kith-town/commit/f6998b0161a8eb217f8992b5ee237b7327bdc7e5), [`8f1f448`](https://github.com/kith-town/kith-town/commit/8f1f44891925d77d45c2f63420ae289ead0c74df)]:
  - @kithtown/core@3.3.0

## 3.1.0

### Minor Changes

- [#386](https://github.com/kith-town/kith-town/pull/386) [`b514547`](https://github.com/kith-town/kith-town/commit/b5145473295f1bd4f1dab9fb4bdbe93e4e626687) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A new password changes only the password. Resetting or changing it still signs out every browser, but Google and Discord attached to the account stay attached and still sign in to it; before, both came off and had to be attached again. One exception: a reset on an account whose address was never confirmed takes them off, since a stranger who signed up with that address may have attached them. The `taken-off` outcome is gone, so `password.pages.signIn` and `<st-sign-in cookie-prefix>` are no longer read (both are still accepted).

### Patch Changes

- [#385](https://github.com/kith-town/kith-town/pull/385) [`004a4cc`](https://github.com/kith-town/kith-town/commit/004a4cc0d5e78d7375fe038f43675689950fa77b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A form control (`st-button`, `st-field`, `st-select`, `st-checkbox`, `st-switch`, `st-segmented`, `st-radio-group`) that was disabled and is enabled again takes presses again. It stayed drawn disabled, so a form's Save button that waits for a change could be used only with Enter.
- Updated dependencies []:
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

- Updated dependencies [[`d212d31`](https://github.com/kith-town/kith-town/commit/d212d31742ebbe9b258aa72dd1d4e9bcbd217885)]:
  - @kithtown/core@3.0.0

## 2.30.0

### Minor Changes

- [#376](https://github.com/kith-town/kith-town/pull/376) [`9d471be`](https://github.com/kith-town/kith-town/commit/9d471be6b4ba703f0c3e71c008593a22a0111a0d) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `signOutHere()` (`@kithtown/ui/sign-out`): signing out of a site that keeps a player's work in the browser. It sends what is still waiting, warns about anything the account does not have, ends the session, then removes this browser's copy. `confirmDialog()` now answers no when the page removes its dialog unanswered, instead of never answering.

### Patch Changes

- [#375](https://github.com/kith-town/kith-town/pull/375) [`89d638b`](https://github.com/kith-town/kith-town/commit/89d638b85c8b443838c66adb2115b32e82d439df) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Every element now passes an axe scan (WCAG 2.2 AA) in every theme, by day and by night. What it fixed: Lantern's light ember and danger red, Sage's light accent, success and warning, and the unthemed subtle ink are a shade darker, so small text in them reads; an away `st-seat` is dimmed by quieter ink instead of see-through text; `st-search`'s "No matches" is a disabled option, so its list is never an empty listbox; and `st-sign-in`'s links under the form are tall enough to press.
- Updated dependencies []:
  - @kithtown/core@2.30.0

## 2.29.0

### Minor Changes

- [#370](https://github.com/kith-town/kith-town/pull/370) [`136079c`](https://github.com/kith-town/kith-town/commit/136079c941ad864f55dbaaebeea64642c551e460) Thanks [@alxjrvs](https://github.com/alxjrvs)! - What the sites needed to come back onto the kit. `@kithtown/bot/rest`: `discordRest(token, { retries })`, a bot's own calls to Discord's REST API over `fetch` alone (each attempt timed out, a POST never sent twice after a server error), and `DiscordRestError` for a refusal. `deployCommands` now times out and tries again after a server error or a dropped connection. `@kithtown/ui`: `<st-page native>`, the page shell around a site's own header, `<main>` and footer, with its layout in `@kithtown/ui/page.css` so it needs no script; `st-page` prints as a plain block. `@kithtown/gates/biome`: the one code format every Kith Framework repo extends. New sites extend it, on Bun 1.4.5.

### Patch Changes

- Updated dependencies []:
  - @kithtown/core@2.29.0

## 2.28.0

### Minor Changes

- [#365](https://github.com/kith-town/kith-town/pull/365) [`2791067`](https://github.com/kith-town/kith-town/commit/279106771516be4902b2941b2ab0ed02fd7d33d1) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kit hygiene. `@kithtown/ui/lantern` and `@kithtown/ui/themes/lantern.css` ship Lantern, Kith.town's theme, dark and light, from one source; the Kith section's inner surface now uses Lantern's sunken (`#100a07`). The React, Vue, Astro and Svelte wrappers are written from `elements.json`: every wrapper now takes each prop with `| undefined`, Vue's checkbox, radio and radio group take `aria-label`, Astro's account menu and sign-in take the props they were missing, and Astro's types match the elements' (`Space`, now exported from box, stack, cluster and grid). `@kithtown/bot` re-exports `@randsum/discord` by name instead of `export *`, so a RANDSUM release changes the kit only through a kit change. The worker's sign-in is split into parts, with no change to its API.

### Patch Changes

- Updated dependencies [[`35c163f`](https://github.com/kith-town/kith-town/commit/35c163f70e7e27ebde95e13eccf86bb23705852c)]:
  - @kithtown/core@2.28.0

## 2.27.0

### Patch Changes

- [#344](https://github.com/kith-town/kith-town/pull/344) [`4b9197b`](https://github.com/kith-town/kith-town/commit/4b9197b3820c18b4c7b48db480c0822f74714e37) Thanks [@alxjrvs](https://github.com/alxjrvs)! - docs: the Kith.town section (`<st-campaign-card variant="member">`, or `<st-managed-by>` before a campaign is on Kith.town) leads a campaign's home, its Overview tab, on every game site; `st-campaign`, the card and a new site's AGENTS.md say so.

- [#343](https://github.com/kith-town/kith-town/pull/343) [`3e3c001`](https://github.com/kith-town/kith-town/commit/3e3c001a42f857224e6ef00fefafcb18502e1af2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-sheet`'s docs say the rule every site keeps: a player's own sheet and the same character's sheet in a campaign are one layout, and the campaign's adds only the Party, at the head of the rail.

- [#347](https://github.com/kith-town/kith-town/pull/347) [`323d778`](https://github.com/kith-town/kith-town/commit/323d778b298a92b3c1a700a6fad4e8bd2282c0bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - docs: the framework is the Kith Framework; Kith.town is the site, the campaign hub at kith.town. Package descriptions, READMEs and a new site's README and AGENTS.md say so. Changelogs drop the empty entries every fixed-group release left behind.
- Updated dependencies [[`323d778`](https://github.com/kith-town/kith-town/commit/323d778b298a92b3c1a700a6fad4e8bd2282c0bb)]:
  - @kithtown/core@2.27.0

## 2.26.1

### Patch Changes

- [#337](https://github.com/kith-town/kith-town/pull/337) [`6e324bd`](https://github.com/kith-town/kith-town/commit/6e324bddf73f349d9910e70a8090964a116ef356) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-sheet` and `st-campaign` never run wider than the site's frame (`--st-frame`, the header's width): their host caps at it and centres, even in a column that is wider. A site whose sheet bleeds on purpose sets `max-inline-size: none` on the element.
- Updated dependencies []:
  - @kithtown/core@2.26.1

## 2.26.0

### Minor Changes

- [#330](https://github.com/kith-town/kith-town/pull/330) [`1baf502`](https://github.com/kith-town/kith-town/commit/1baf5025f5b0063bb5e82c62fb9d72d21a71bcbb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - One frame for a site's header, main column and footer: `st-page` and `st-footer` now read `--st-frame` (content width, 72rem) and `--st-gutter` (least space beside it, 1rem), and the new `@kithtown/ui/frame.css` (`kithtown/ui/frame.css`) gives a site's own header the same edges with `.st-frame` or, on a full-bleed bar, `.st-frame-inset`. `--st-footer-width` still works and wins over `--st-frame` for the footer alone.

- [#336](https://github.com/kith-town/kith-town/pull/336) [`5386fea`](https://github.com/kith-town/kith-town/commit/5386fea1605d2e729d70aede9004e217c8ee79d1) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Sign in on each game site's own page: `handOff.relay` on a site that takes hand-offs answers its own `/auth/relay/` routes by relaying email sign-in, sign-up, forgot and reset to the central site's new `Auth.relay` over a service binding, and signs the visitor in with a pass bound to its own challenge. `handOff.ownSignIn` makes a "Sign in" button sign in at once when the visitor is signed in on the central site, and otherwise land on the site's own sign-in page. `sign-in=discord|google` goes straight through the central site's provider and back. `<st-sign-in>` gains `account` (whose account it is), joins provider links that already carry a query with `&`, shows a relayed sign-up's 202 message, and sends an emailed confirm link's token with a sign-in. `<st-account-menu>` gains `sign-up-href` for a "Create account" link beside "Sign in".

### Patch Changes

- Updated dependencies []:
  - @kithtown/core@2.26.0

## 2.25.0

### Patch Changes

- Updated dependencies [[`383bd23`](https://github.com/kith-town/kith-town/commit/383bd236853f0f72fce84c0a0cd5387ac6548763)]:
  - @kithtown/core@2.25.0

## 2.24.0

### Minor Changes

- [#311](https://github.com/kith-town/kith-town/pull/311) [`3adfd14`](https://github.com/kith-town/kith-town/commit/3adfd14546b9ae21bd87443a33ac956da4d311fb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The Kith.town brand lands in the kit: `<st-kithtown-stamp>` is now the Kith.town sign (KITH, the round table as its dot, TOWN, punched through an enamel plate), its `mark-only` form is the redrawn round table, the Kith section of `<st-campaign-card>` uses the table's small cut, and the Lantern roles move to the new "Lantern, hotter" palette (ember `#ff6a2b`, brass `#f3c35c`, coal `#160f0b`).

### Patch Changes

- Updated dependencies [[`8d79ec1`](https://github.com/kith-town/kith-town/commit/8d79ec1ee212a57a5fd623ec68fa5f14f10efeca)]:
  - @kithtown/core@2.24.0

## 2.23.0

### Minor Changes

- [#308](https://github.com/kith-town/kith-town/pull/308) [`0ec1018`](https://github.com/kith-town/kith-town/commit/0ec1018351ddc5517d37841ddeb76164909a2a31) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-live` keeps its whole frame, bar and tabs included, `--st-live-inset-top`, `-right`, `-bottom` and `-left` in from its edges: set them from Discord's `--discord-safe-area-inset-*` in an Activity.

### Patch Changes

- Updated dependencies []:
  - @kithtown/core@2.23.0

## 2.22.0

### Minor Changes

- [#305](https://github.com/kith-town/kith-town/pull/305) [`5451b53`](https://github.com/kith-town/kith-town/commit/5451b532aef5a2cc2c9aa9ecf8b586a112829a80) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-sign-in`, the one sign-in page every site shows: sign in, create an account, forgot and reset password and confirm an email against `createAuth`'s routes, with Continue with Discord and Continue with Google beside the email form (`methods`). It draws its form in the page so password managers save it (`@kithtown/ui/sign-in.css` is its look), goes to the address's `?to=` after any sign-in (never off the site), and on a central site names the sibling it signs visitors in for (`sites`, picked by `?site=`). React, Vue, Astro and Svelte wrappers as for every element.

### Patch Changes

- Updated dependencies []:
  - @kithtown/core@2.22.0

## 2.21.2

### Patch Changes

- [#302](https://github.com/kith-town/kith-town/pull/302) [`5f63ac0`](https://github.com/kith-town/kith-town/commit/5f63ac036105e2c0906e3d2014330e7fa9c325d4) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-live` prints as a page: every region in turn at its whole height, every pane (a shut pane is shut on a screen only), and no tab row.
- Updated dependencies []:
  - @kithtown/core@2.21.2

## 2.20.0

### Patch Changes

- Updated dependencies [[`aa225ab`](https://github.com/kith-town/kith-town/commit/aa225abf28dbe3cb4798589e9f8f0ca3ed1621f9)]:
  - @kithtown/core@2.20.0

## 2.19.0

### Minor Changes

- [#282](https://github.com/kith-town/kith-town/pull/282) [`a8dccb6`](https://github.com/kith-town/kith-town/commit/a8dccb65a1661e89b209c090b1e31f55a31efc20) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-tip-jar>` (`@kithtown/ui/tip-jar`, with React, Vue and Astro wrappers): a small mug-and-"Tip jar" link to Jrvs's Ko-fi (the one salvageunion.io already links), in the ink around it. `st-footer` draws it at link height ahead of the stamps (its `tip-jar` part, opening where `stamp-target` says), so no footer grows. An empty `href` hides it.

### Patch Changes

- [#286](https://github.com/kith-town/kith-town/pull/286) [`747b5de`](https://github.com/kith-town/kith-town/commit/747b5def0b0dbb73b1472ad1fcb72bf8d91590da) Thanks [@alxjrvs](https://github.com/alxjrvs)! - User-facing words say "Kith.town", never bare "Kith".
- Updated dependencies []:
  - @kithtown/core@2.19.0

## 2.18.0

### Minor Changes

- [#280](https://github.com/kith-town/kith-town/pull/280) [`383e07e`](https://github.com/kith-town/kith-town/commit/383e07ee5ddf4918f8b8535f4036fdfb3c99ce74) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-live` takes a site's own tab row in a `tabs` slot: it stands where the kit's tabs would (on a narrow screen), the site sets `open` from it, and the kit still opens the right region and pane.

- [#275](https://github.com/kith-town/kith-town/pull/275) [`6199832`](https://github.com/kith-town/kith-town/commit/61998323280014b8cf40994511402461bceab9bd) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-live` panes: a region's children marked `data-live-tab` (with `data-live-name`) each get their own phone tab, ordered by `tab-order`, so a region holding several things (Crew, Rolls, Feed, Rules) keeps one tab each on a phone. `open` and `st-live-open` now carry a tab's value: a region or a pane's name.
  
  `LiveTab` (a region or a pane's name) widens the type of `open` and of `st-live-open`'s `open` from `LiveRegion`; no site used `st-live` before this. An unknown `open` is kept (a pane may still be loading) and shows the main area.

### Patch Changes

- Updated dependencies []:
  - @kithtown/core@2.18.0

## 2.17.0

### Minor Changes

- [#271](https://github.com/kith-town/kith-town/pull/271) [`ba11119`](https://github.com/kith-town/kith-town/commit/ba11119a36cb80e9213886fe5074fb7bc035dfb7) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `memberCampaign(table)` (from `@kithtown/ui/campaign-card` and its React wrapper) turns the `ManagedTable` a game site reads from Kith into the member card's `campaign`, in the browser where the card renders (its module defines the element, so a Worker hands the table through rather than importing it), so SalvageUnion.io and Duality Town fill the Kith section the same way. The member card takes a `tally` when it has no names, and a channel with no name (it says `channel-name-label`). `ManagedTable` gains `upcoming`, the sessions after the next one (up to `MANAGED_UPCOMING`, 3).

### Patch Changes

- Updated dependencies []:
  - @kithtown/core@2.17.0

## 2.16.0

### Minor Changes

- [#264](https://github.com/kith-town/kith-town/pull/264) [`32b8c1f`](https://github.com/kith-town/kith-town/commit/32b8c1fb5903e0ad29ae02b5b975fd25ae2d01f2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-campaign-card variant="member">` is now the Kith section for a game site's campaign sidebar: a collapsible panel in Kith's Lantern colours (not a link) with the next session, who's coming and the reader's In / Maybe / Out (`st-answer`, which the site saves and hands back as `answer`; `closed` folds it, `st-toggle` when the reader does), the Discord channel, the sessions after it, the last recap and a button to the campaign on Kith.town. It reads new optional member fields on `CampaignCardData` (`role`, `session`, `attendance`, `answer`, `channel`, `upcoming`, `recap`) and keeps the `member` slot for a site's own extras. The public card is unchanged. This replaces the placeholder `member` variant shipped in 2.14.0 (the public card plus a `member` slot), which no site uses.

- [#263](https://github.com/kith-town/kith-town/pull/263) [`977ee09`](https://github.com/kith-town/kith-town/commit/977ee09d55f7507baa2b310aad199237a66ff200) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-live`, the live dashboard every game site and Kith.town share: a thin top bar, the main area with a side column to its right and a bottom row under both (centred, the main area capped by `--st-live-main-max`), tabs at the foot on a phone, and a table mode that shows one focus screen and keeps the screen awake. With React, Vue and Astro wrappers.

- [#263](https://github.com/kith-town/kith-town/pull/263) [`977ee09`](https://github.com/kith-town/kith-town/commit/977ee09d55f7507baa2b310aad199237a66ff200) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-track`, `st-clock` and `st-feed`: the trackers, progress clocks and table log a live dashboard shares.

### Patch Changes

- Updated dependencies [[`2da6fd8`](https://github.com/kith-town/kith-town/commit/2da6fd8662cdfb1245fd3486678087b02034d288)]:
  - @kithtown/core@2.16.0

## 2.15.0

### Minor Changes

- [#250](https://github.com/kith-town/kith-town/pull/250) [`670c116`](https://github.com/kith-town/kith-town/commit/670c1162e06584d30ea0d519739a9e8caa15b1c2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Pack elements every game site can share: `st-pack-editor` (the editor shell: heading and save status, the pack's own fields, the game's sections, why it cannot be listed yet, the licence tick and actions), `st-licence-tick` ("I made this, or have the right to share it, under …"; fires `st-tick`) and `st-report-queue` (a site admin's reported and hidden packs; fires `st-moderate`), each with React, Vue and Astro wrappers and Svelte types.

- [#253](https://github.com/kith-town/kith-town/pull/253) [`7dba243`](https://github.com/kith-town/kith-town/commit/7dba24354405e46c2d335232c8dff53bd5c0a9ca) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-select`: a labelled drop-down choice with a hint and an error line, whose choices are `options` (property, or attribute as JSON). With `native` it wraps the site's own `<select>` and draws nothing; `@kithtown/ui/field.css` gives that select the kit's look.

### Patch Changes

- Updated dependencies []:
  - @kithtown/core@2.15.0

## 2.14.0

### Minor Changes

- [#255](https://github.com/kith-town/kith-town/pull/255) [`f40d574`](https://github.com/kith-town/kith-town/commit/f40d574a2841f80a30ef1b31aacfb86cf5bd2c75) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-campaign-card`: one campaign as a card that links to it, drawn from Kith.town's public directory entry (no people's names), with React, Vue and Astro wrappers. It never fetches. `variant="member"` adds a `member` slot. The client learns `GET /directory/campaigns/{slug}`.

### Patch Changes

- Updated dependencies [[`6c1fbf1`](https://github.com/kith-town/kith-town/commit/6c1fbf19c5880ba3a982e2a4401c4584c2e6997c)]:
  - @kithtown/core@2.14.0

## 2.13.0

### Minor Changes

- [#234](https://github.com/kith-town/kith-town/pull/234) [`04cfe1d`](https://github.com/kith-town/kith-town/commit/04cfe1db1058699f723bdca5767c2b9283cbf397) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-box` takes `native`: the site's own panel goes in the slot (or the host wears the site's classes) and the element draws nothing, as `st-button`, `st-field` and `st-checkbox` already do.

- [#240](https://github.com/kith-town/kith-town/pull/240) [`53a36ef`](https://github.com/kith-town/kith-town/commit/53a36ef2569ecc17e1d65b9dbd6bffc55c941097) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-share` (`@kithtown/ui/share`, with React, Vue and Astro wrappers): one share dialog body for every site. "Who can see it" as radios over the core's `Visibility`, in the site's own answers and words; the link answer opens onto the address and a Copy button, with `qr` and `aside` slots. Its `st-change` is cancelable, so a page can save first.

- [#227](https://github.com/kith-town/kith-town/pull/227) [`7c1e58b`](https://github.com/kith-town/kith-town/commit/7c1e58bf4d191d9ef2aa8f9a376c95b20bbee42b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Character sheet layout pieces every game site renders in its own style: `st-sheet` (name, pages to its right, actions, one or two stat rows that fold into a sticky bar, the page and an At the table rail), `st-stat-row` (a row of stats with Undo and Roll at its end) and `st-sheet-columns` (the Sheet page's sections side by side), each with React, Vue and Astro wrappers.

### Patch Changes

- Updated dependencies [[`fe99ce9`](https://github.com/kith-town/kith-town/commit/fe99ce924c380ec00c547954e5b8ec22561f7251)]:
  - @kithtown/core@2.13.0

## 2.12.0

### Minor Changes

- [#212](https://github.com/kith-town/kith-town/pull/212) [`5ae3f56`](https://github.com/kith-town/kith-town/commit/5ae3f56f125aedc9ced22d260f2ef613d3199940) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Campaign layout pieces every game site renders in its own style: `st-campaign` (head, tabs, main column and side rail), `st-campaign-head` (name, role chip, facts, actions), `st-seat` (one seat at the table, with `you` and `away`) and `st-visibility` (GM only or Shared), each with React, Vue and Astro wrappers.

### Patch Changes

- Updated dependencies []:
  - @kithtown/core@2.12.0

## 2.9.1

### Patch Changes

- Updated dependencies [[`c053c16`](https://github.com/kith-town/kith-town/commit/c053c16694b5d002cfa8b5659e28353ae07fe1ec)]:
  - @kithtown/core@2.9.1

## 2.8.0

### Patch Changes

- Updated dependencies [[`89ff35a`](https://github.com/kith-town/kith-town/commit/89ff35ad1e50aae0dd68b084fa687550f517f8e7)]:
  - @kithtown/core@2.8.0

## 2.1.0

### Patch Changes

- [#167](https://github.com/kith-town/kith-town/pull/167) [`19cdafb`](https://github.com/kith-town/kith-town/commit/19cdafbc6f2ec74b92ffca992178c4f8ec4af887) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The Kith.town stamp's mark now seats people at the table: six figures, each a head over shoulders, round the ring.
- Updated dependencies []:
  - @kithtown/core@2.1.0

## 2.0.0

### Major Changes

- [#160](https://github.com/kith-town/kith-town/pull/160) [`a0d4ca3`](https://github.com/kith-town/kith-town/commit/a0d4ca36e4ec03d77d85a72307671386071927bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SRD.town is now Kith.town. Every package moves to a new name: `srdtown` is now `kithtown`, `@srdtown/*` is `@kithtown/*`, and `@srdtown/kith` (Kith's /v1 client) is `@kithtown/client`. The CLIs `srdtown-gates` and `srdtown-rules` are `kithtown-gates` and `kithtown-rules` (`kithtown gates|rules`). `<st-srdtown-stamp>` is `<st-kithtown-stamp>`, now Kith's round table and "Kith.town", linking to dev.kith.town, and the footer's `srdtown-stamp` part is `kithtown-stamp`. `/api/info.json` sends `kithtown: { compat }`; `parseApiInfo` still reads a 1.x site's `srdTown`. The old packages are deprecated with a pointer here. To move a site: swap the dependency and imports (`srdtown/ui/button` becomes `kithtown/ui/button`), the bin names, and any `st-srdtown-stamp` tag.

### Patch Changes

- Updated dependencies [[`a0d4ca3`](https://github.com/kith-town/kith-town/commit/a0d4ca36e4ec03d77d85a72307671386071927bb)]:
  - @kithtown/core@2.0.0

## 1.3.0

### Minor Changes

- [#154](https://github.com/SRD-town/srdtown/pull/154) [`e889798`](https://github.com/SRD-town/srdtown/commit/e8897987023512aba4c0e64baeb814de8a75c450) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Managed tables, the kit's half: `<st-managed-by>` (where a game site's table is run on Kith, or an invitation to run it there) and `<st-managed-panel>` (the table on Kith: its name, when it next plays, a line of facts, the player's buttons), with React, Vue, Astro and Svelte wrappers; and in `@srdtown/kith`, `managedTable` (what the panel shows, read through KithGateway, `null` when Kith has no such table or can't be reached), `kithCampaignId` (a pasted kith.town table link to its id) and `kithCampaignUrl`.

### Patch Changes

- [#132](https://github.com/SRD-town/srdtown/pull/132) [`47ccab2`](https://github.com/SRD-town/srdtown/commit/47ccab2543429e9ccf67118c15f8593c0202eaed) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Point the repository links at the new GitHub home, SRD-town/srdtown.
- Updated dependencies [[`47ccab2`](https://github.com/SRD-town/srdtown/commit/47ccab2543429e9ccf67118c15f8593c0202eaed)]:
  - @srdtown/core@1.3.0

## 1.2.0

### Minor Changes

- [#130](https://github.com/jrvs-works/srdtown/pull/130) [`0aeb1f4`](https://github.com/jrvs-works/srdtown/commit/0aeb1f4b3cbc7f8d5a462c0f25dd78571225ffad) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Adds the SRD.town stamp, `<st-srdtown-stamp>` (with React, Vue and Astro wrappers): the book-town in a squircle frame and "SRD.town", one colour, linking to srd.town; `mark-only` shows the book-town alone for a narrow row. `<st-footer>` now draws it between the slotted stamps and JRVS.works, so a site that rolls dice reads Rolls by RANDSUM, SRD.town, JRVS.works; `stamp-target` reaches it too, and it is the footer's `srdtown-stamp` part.

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@1.2.0

## 1.1.0

### Patch Changes

- [#125](https://github.com/jrvs-works/srdtown/pull/125) [`69c7013`](https://github.com/jrvs-works/srdtown/commit/69c701371d568a1350548a0dc5f4598f18acade2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The kit's name in the READMEs is now SRD.town. Package names stay `@srdtown/*`.
- Updated dependencies [[`69c7013`](https://github.com/jrvs-works/srdtown/commit/69c701371d568a1350548a0dc5f4598f18acade2)]:
  - @srdtown/core@1.1.0

## 1.0.0

### Major Changes

- [#111](https://github.com/jrvs-works/srdtown/pull/111) [`0a96b77`](https://github.com/jrvs-works/srdtown/commit/0a96b77fdfa185fc998b4e854b66130f9eb2190b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SrdTown 1.0. The Stage 1 exit check passed: SalvageUnion.io and Duality Town run on the kit with builds identical to before it. From 1.0 on, the packages follow semver, so a breaking change needs a major version and sites can take minor and patch updates automatically. No code changes in this release.

### Patch Changes

- Updated dependencies [[`0a96b77`](https://github.com/jrvs-works/srdtown/commit/0a96b77fdfa185fc998b4e854b66130f9eb2190b)]:
  - @srdtown/core@1.0.0

## 0.31.2

### Patch Changes

- [#122](https://github.com/jrvs-works/srdtown/pull/122) [`c99f064`](https://github.com/jrvs-works/srdtown/commit/c99f064dbe4e071e1aa39ca5fb148a73abeb1909) Thanks [@alxjrvs](https://github.com/alxjrvs)! - st-dialog's scroll lock locks the element(s) that hold the page's scroll and never makes a new scroll box, so `position: sticky` bars stay stuck behind a modal.
- Updated dependencies []:
  - @srdtown/core@0.31.2

## 0.31.1

### Patch Changes

- [#120](https://github.com/jrvs-works/srdtown/pull/120) [`147faeb`](https://github.com/jrvs-works/srdtown/commit/147faebd78da14365514aac15f2059bb25b640f0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-toaster` lets its notices' clocks run again when the notice that held the keyboard focus is taken away (its Undo pressed, say): browsers often send no `focusout` for a node that leaves, which held every later notice for good.
- Updated dependencies []:
  - @srdtown/core@0.31.1

## 0.31.0

### Minor Changes

- [#117](https://github.com/jrvs-works/srdtown/pull/117) [`e32251d`](https://github.com/jrvs-works/srdtown/commit/e32251d0f66f10b2212d90c1cf685a77a7d927d9) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-dialog` gains `native`: it drives the site's own `<dialog>` (in its slot, in the site's look) instead of drawing one. The site owns `open` and closes it by setting `open` to false; Escape, a press on the backdrop, a `method="dialog"` form and `close()` fire `st-close` for it to act on (a dialog the browser closes itself stays closed until the site sets `open`), and an Escape the page already handled with `preventDefault()` is left alone. It opens as a modal that locks the page's scroll and brings the page's `st-toaster` in front with it when that toaster stands straight in `<body>` (as `toast()` puts one; a toaster made while a modal is open is made in it), or with `contained` as a dialog over one part of the page that keeps Tab inside it and closes on a press outside. `alert` stops a backdrop press closing it. Focus starts on `initialFocus` (else the dialog's `autofocus` element, else the first thing Tab reaches, kit buttons included) and returns to `returnFocus` (else what had it before).

### Patch Changes

- [#119](https://github.com/jrvs-works/srdtown/pull/119) [`d84bc53`](https://github.com/jrvs-works/srdtown/commit/d84bc5329985da1aede2111109f5944944fe72f2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-toaster` holds its notices' clocks while the page is hidden (another tab, a minimised window), and gives each at least a second once the page shows again, so an Undo is still there when the reader comes back.
  
  A notice's `onAutoClose` therefore waits for the reader to come back: a site that commits work when an Undo times out should also commit on `pagehide`.

- [#117](https://github.com/jrvs-works/srdtown/pull/117) [`e32251d`](https://github.com/jrvs-works/srdtown/commit/e32251d0f66f10b2212d90c1cf685a77a7d927d9) Thanks [@alxjrvs](https://github.com/alxjrvs)! - An Escape that hides an open `st-tooltip` is taken (`preventDefault`), so a dialog around it stays open.
  A hover-opened `st-popover` inside an open dialog takes the Escape that closes it, so the dialog stays open.
- Updated dependencies []:
  - @srdtown/core@0.31.0

## 0.30.0

### Minor Changes

- [#115](https://github.com/jrvs-works/srdtown/pull/115) [`7b486c6`](https://github.com/jrvs-works/srdtown/commit/7b486c67d052d4bbef8f486ec10c308bc4623bf6) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Four elements for record-heavy pages such as a GM's dashboard. `st-status` is a state in a word with a dot in its tone (`success`, `warning`, `danger`, `brand`, or `neutral`), text rather than a pill. `st-data-table` wraps a site's own `<table>` in the light DOM (with `@srdtown/ui/data-table.css`), scrolls it sideways when it is wide, and sorts a column whose header has `data-sort` (`text`, `number` or `date`; a cell's `data-value` sorts in place of its text). `st-inbox-item` is one thing waiting on someone: its status, source and time, a heading, a line of facts and its buttons, which wrap under the words on a narrow screen. `st-month` is a month as a calendar, a week to a row, with a slot per day named by its ISO date (`monthWeeks()` gives the grid).

- [#112](https://github.com/jrvs-works/srdtown/pull/112) [`0e8239f`](https://github.com/jrvs-works/srdtown/commit/0e8239f863145489b9b952e7a6dff803c7a6e987) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-toaster` grows what a site's toasts need: a `position` (bottom-center, bottom-left, bottom-right, top-center), `icons` per tone (and the close mark), and per toast an `id` (a toast posted with a live id replaces it in place), a `description`, an `action` and a `cancel` button, `closable`, `icon`, `onDismiss` and `onAutoClose`. A message may be a node. A toast's timer waits while it is hovered or focused, and while the toaster is out of the page. `native` draws the toasts in the toaster's light DOM, for a site that styles them itself. `label` names the region, now a labelled polite live region rather than `role="status"` (which re-read the whole stack on each change). `dismissToast(id?)` and `activeToasts()` join `toast()`.

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@0.30.0

## 0.29.1

### Patch Changes

- [#106](https://github.com/jrvs-works/srdtown/pull/106) [`3bacdce`](https://github.com/jrvs-works/srdtown/commit/3bacdcec89556d6aa1139800c4be928dd248f903) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-popover` finds the site's own button inside a native `st-button` even when the page never loads `st-button`'s code (it reads the `native` attribute).
- Updated dependencies []:
  - @srdtown/core@0.29.1

## 0.28.0

### Minor Changes

- [#100](https://github.com/jrvs-works/srdtown/pull/100) [`eb04a65`](https://github.com/jrvs-works/srdtown/commit/eb04a657cecda995f54d5c6627e0447155f8c8cc) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-account-menu` takes `native`: a menu of the site's own trigger (slot `trigger`) and rows (`role="menuitem"` children, `role="separator"` between groups), in the site's look. The element runs the menu-button pattern (open from the trigger by click, Enter, Space or the arrows; looping arrows, Home, End and typeahead between rows; the pointer highlights; Enter, Space or a click choose; a choice, Escape or a click outside close it, a choice or Escape returning focus to the trigger; Tab closes), marks the highlighted row `data-highlighted`, names the menu by `label`, sets `--st-menu-available-height` on the panel and fires `st-toggle`.

### Patch Changes

- [#101](https://github.com/jrvs-works/srdtown/pull/101) [`8432bda`](https://github.com/jrvs-works/srdtown/commit/8432bda752d91968f5219976d21e003cae401f50) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-popover` around a native `st-button` takes the site's own button inside it as its trigger, so `aria-expanded` lands on the control people use.
- Updated dependencies []:
  - @srdtown/core@0.28.0

## 0.27.0

### Minor Changes

- [#96](https://github.com/jrvs-works/srdtown/pull/96) [`f760da0`](https://github.com/jrvs-works/srdtown/commit/f760da08bb6d383d5dce91b89ff2f4fd1e6b1cb2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-citation` takes `printings`: a line of citations, one per printing, which the site writes as children in slots `printing-1`, `printing-2`… (its own links or text). The element sets them on one line with a bold `separator` (default `//`) between two, breaking the line only there; server-rendered, it needs no script.

- [#98](https://github.com/jrvs-works/srdtown/pull/98) [`f22c037`](https://github.com/jrvs-works/srdtown/commit/f22c03779ccccdf6eec19ebb60169fee80f7b000) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Add `st-checkbox`, `st-radio` and `st-radio-group`, and `native` on `st-field`, `st-checkbox` and `st-radio` (the site's own label and input stay in the page), with `@srdtown/ui/field.css` and `@srdtown/ui/choice.css` for their kit look.

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@0.27.0

## 0.26.0

### Minor Changes

- [#93](https://github.com/jrvs-works/srdtown/pull/93) [`e56b111`](https://github.com/jrvs-works/srdtown/commit/e56b11180b730f98a13df8d13815f751ca8f23f0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-popover` opens its panel in the top layer, placed beside its trigger (so no card clips it), with `side` (`bottom`, `top`; it flips when there is no room), `align` (`start`, `center`, `end`), `offset`, `hover` (opens under the pointer; a click keeps it open) and `arrow`.

### Patch Changes

- [#97](https://github.com/jrvs-works/srdtown/pull/97) [`6dae347`](https://github.com/jrvs-works/srdtown/commit/6dae3477cd674a8ef3098d1ca39f21ae6c14d369) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-search`: the arrow keys go back to the field past either end of the list (no row highlighted, so Enter sends what is typed as `st-submit`) instead of wrapping round to the other end.

- [#91](https://github.com/jrvs-works/srdtown/pull/91) [`e6d81e7`](https://github.com/jrvs-works/srdtown/commit/e6d81e738ab1c4a6bebc20f3097dbeaf511bb00e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-tabs` waits for its tabs and panels to be defined before it drives them (and leaves a row not yet upgraded to draw itself), so a page that loads the tab modules after drawing its tabs no longer throws (`tab.requestUpdate is not a function`) when the root upgrades first.
- Updated dependencies []:
  - @srdtown/core@0.26.0

## 0.25.0

### Minor Changes

- [#82](https://github.com/jrvs-works/srdtown/pull/82) [`18e88d6`](https://github.com/jrvs-works/srdtown/commit/18e88d65f1305db98d0d0b41a1d25417a4debcb7) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-install-prompt` takes `native`, which keeps the site's own button (its child) as the control, and exports `holdInstallOffer(event)` for a site that catches `beforeinstallprompt` itself before the module loads.

- [#87](https://github.com/jrvs-works/srdtown/pull/87) [`0a8aea8`](https://github.com/jrvs-works/srdtown/commit/0a8aea8059daa73e727dc7dbdb523eb7c414a389) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-search own` drives a field and result rows the site draws itself (combobox ARIA, arrow keys, Enter fires `st-option` and clicks the row). Enter that picks nothing, with something typed, now fires `st-submit` with the query (cancel it to keep the key); before, it did nothing. ArrowUp with nothing highlighted goes to the last suggestion (it went to the second-to-last). `st-state` with an empty `heading` draws none, for a site that titles the state itself, and draws no actions row without actions.

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@0.25.0

## 0.24.0

### Minor Changes

- [#79](https://github.com/jrvs-works/srdtown/pull/79) [`0988ba8`](https://github.com/jrvs-works/srdtown/commit/0988ba82d59e57b33fa730b75b7e5d162a894c21) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Written `st-tab`s with no `st-tab-panel` stand alone: the page shows its own regions, each tab keeps the `aria-controls` the page gave it, and the tabs keep selection, the tab order and the keyboard. The tabs no longer remove an `aria-controls` they did not set.

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@0.24.0

## 0.23.0

### Minor Changes

- [#77](https://github.com/jrvs-works/srdtown/pull/77) [`6bc8d4f`](https://github.com/jrvs-works/srdtown/commit/6bc8d4fa324e4d4f276f608f311f30ef43ee6de6) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-segmented` holding a site's own buttons is itself the named group (`role="group"`, `aria-label` from `label`), so server-rendered markup that writes those attributes has its group before any script, and tests find it without reaching into a shadow root.

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@0.23.0

## 0.22.0

### Minor Changes

- [#75](https://github.com/jrvs-works/srdtown/pull/75) [`8c83f18`](https://github.com/jrvs-works/srdtown/commit/8c83f185b1141d90a1bef19679f1c3821c3defd1) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-backup-tools` takes a site's own Import and Export all buttons in its `import` and `export` slots, so a site keeps its button look; the element wires them and hides the export slot while `count` is zero.
  
  `st-segmented` with no `options` is the named group (`role="group"`, `label`) around a site's own pressed buttons, which keep their state, handlers and look.
  
  `st-backup-tools`'s status line stays out of the layout until the first import says something.

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@0.22.0

## 0.21.0

### Minor Changes

- [#73](https://github.com/jrvs-works/srdtown/pull/73) [`51234d6`](https://github.com/jrvs-works/srdtown/commit/51234d6345324fed4483aef8fd68af7a379a3e07) Thanks [@alxjrvs](https://github.com/alxjrvs)! - New pieces for the SRD sites: `st-segmented multiple` (any number of pressed options, `fill` and `wrap`), `st-tab` (tabs written in the page, so each tab and its panel name each other by id), `st-note inline` (one line with a tag, linked with `href`), `st-theme-toggle` with `themeHeadScript()`, `st-discord-reply` (a picture of a bot's reply) and `st-backup-tools` (Import and Export all).

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@0.21.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`b07e0b8`](https://github.com/jrvs-works/srdtown/commit/b07e0b8fc43ce298967072a2bc01caacaa17f1bf)]:
  - @srdtown/core@0.17.0

## 0.13.0

### Minor Changes

- [#55](https://github.com/jrvs-works/srdtown/pull/55) [`208097f`](https://github.com/jrvs-works/srdtown/commit/208097feea5d3572e4af83fcb62434912dff1866) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-account-menu` fits a site's own sign-in: its sign-in words can be the site's markup in the `sign-in` slot, a cancelable `st-sign-out` event lets a site sign out with fetch and stay on the page, and the avatar, initial, name and sign-out button are parts (`::part(avatar)`, `initial`, `name`, `sign-out`).

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@0.13.0

## 0.12.0

### Minor Changes

- [#53](https://github.com/jrvs-works/srdtown/pull/53) [`c7a7505`](https://github.com/jrvs-works/srdtown/commit/c7a7505a2380e50d9c9802b9d55c52ae9456f4bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-button` gains `native`: the site's own `<button>` or `<a>` goes in its slot and stays in the page, so its semantics, forms, handlers and test queries are the browser's, and it works before script. `@srdtown/ui/button.css` gives it the kit's look by `variant` and `size` at zero specificity, so a site that keeps its own button classes keeps its look.

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@0.12.0

## 0.11.0

### Minor Changes

- [#51](https://github.com/jrvs-works/srdtown/pull/51) [`a6e29ca`](https://github.com/jrvs-works/srdtown/commit/a6e29ca507d6c3c124e091400c27e7e240bb965d) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-search`'s highlighted suggestion is also the `active` part (`::part(active)`), so a site can style the row Enter opens in its own look.

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@0.11.0

## 0.10.0

### Minor Changes

- [#50](https://github.com/jrvs-works/srdtown/pull/50) [`b7eeee0`](https://github.com/jrvs-works/srdtown/commit/b7eeee089cfcfa74cc428a85541e4c11db568f5b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-search` gains `autoactive`: the first suggestion is highlighted as soon as there is one, so Enter goes there (a command palette). The highlighted suggestion scrolls into view as the arrows move it, and the kicker and the no-results line are parts (`::part(kicker)`, `::part(none)`).

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@0.10.0

## 0.9.0

### Minor Changes

- [#47](https://github.com/jrvs-works/srdtown/pull/47) [`9eb5979`](https://github.com/jrvs-works/srdtown/commit/9eb59793a32bd1e1a339711592a1a24327ee1786) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-tabs` finds its `st-tab-panel`s anywhere inside it, not only as children, and a new `st-tab-list` (`@srdtown/ui/tab-list`, with React, Vue and Astro `TabList`) draws the tab row wherever it sits inside the tabs, such as a page's header bar beside other controls.

- [#45](https://github.com/jrvs-works/srdtown/pull/45) [`037a66e`](https://github.com/jrvs-works/srdtown/commit/037a66e0bf35bb876100f6874c267642127c684a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-tooltip` opens its bubble in the top layer (a manual popover) beside its content, so a card with `overflow: hidden` no longer clips it. It flips below when there is no room above, stays inside the viewport, opens after `delay` ms of hover (default 200) and at once on keyboard focus, and draws an arrow (`::part(arrow)`). It follows its content through scrolls while open. Before script runs (server-rendered) it still shows in place on hover and focus. `delay` is a property on every wrapper.

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@0.9.0

## 0.8.0

### Minor Changes

- [#42](https://github.com/jrvs-works/srdtown/pull/42) [`291dae3`](https://github.com/jrvs-works/srdtown/commit/291dae3752952e3556494b16cce8015adc8bc77c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-switch`'s `change` is cancelable: `preventDefault()` puts the switch back, so a page can wait for a save before showing the new state. A listener higher up that already called `preventDefault()` on a bubbling `change` now puts the switch back too. Its thumb is a part (`::part(thumb)`).

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@0.8.0

## 0.7.1

### Patch Changes

- [#39](https://github.com/jrvs-works/srdtown/pull/39) [`705ec6c`](https://github.com/jrvs-works/srdtown/commit/705ec6c7c91956e7f7d04ffa3afb9910d9a70f01) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-stat-block` names each label and value as parts (`stat-label`, `stat-value`), so a site keeps its own stat tiles (Duality Town's uppercase labels and display-face values) through `::part`.
- Updated dependencies []:
  - @srdtown/core@0.7.1

## 0.6.0

### Minor Changes

- [#32](https://github.com/jrvs-works/srdtown/pull/32) [`1236791`](https://github.com/jrvs-works/srdtown/commit/12367917706869e542964c86476de9247abad281) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-footer` puts the `stamps` slot before the JRVS.works stamp, so a site that rolls dice shows Rolls by RANDSUM first, then JRVS.works.

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@0.6.0

## 0.4.0

### Minor Changes

- [#24](https://github.com/jrvs-works/srdtown/pull/24) [`74bdb3c`](https://github.com/jrvs-works/srdtown/commit/74bdb3ca389f49408f271a5875be42919841d5b6) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-button` gains `toggle` and `pressed` (a toggle button, announced and lit in the brand) and `rel` (with `noopener` kept for a new tab); `st-jrvs-works-stamp` gains `target`, and `st-footer` passes its `stamp-target` to it. Under `exactOptionalPropertyTypes`, the React wrappers' base props, and every prop of `Button`, `Footer` and `JrvsWorksStamp`, accept `undefined`. The README says an Astro site installs `@lit-labs/ssr`, and how to keep Enter submitting a form whose submit button is the kit's.

### Patch Changes

- Updated dependencies [[`964b92a`](https://github.com/jrvs-works/srdtown/commit/964b92a00a952ad73f6099a9ef420927740c6c47)]:
  - @srdtown/core@0.4.0

## 0.3.0

### Minor Changes

- [#18](https://github.com/jrvs-works/srdtown/pull/18) [`8aa56f7`](https://github.com/jrvs-works/srdtown/commit/8aa56f70245725499a27d7b24c2c9f79f3c71433) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-footer` puts its stamps at the end of the links' row (the note's, when there are no links), 1.5rem tall, so they add no height to the footer. An empty note adds no gap.

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@0.3.0

## 0.2.0

### Minor Changes

- [#12](https://github.com/jrvs-works/srdtown/pull/12) [`3fcf551`](https://github.com/jrvs-works/srdtown/commit/3fcf5519308f0b0bf7bf9a7c8b1c9384b72b58ac) Thanks [@alxjrvs](https://github.com/alxjrvs)! - First release of `@srdtown/ui`: the SRD sites' shared UI as Lit web components (layout, controls, dialogs and toasts, states, entity card, stat block, citation chip, search, prose, account menu, install prompt, offline banner, and a footer with the JRVS.works stamp), themed per site through `--st-*` role tokens, with React, Vue and Astro wrappers, Svelte types, server rendering, and the Sage theme for srd.town.

### Patch Changes

- [#14](https://github.com/jrvs-works/srdtown/pull/14) [`fce8cb3`](https://github.com/jrvs-works/srdtown/commit/fce8cb3815a45045d7b645a60ad1daa26e0856a2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-tab-panel` no longer throws when it upgrades before the `st-tabs` around it, as it can on an Astro page that loads each element's script separately.
- Updated dependencies [[`e706539`](https://github.com/jrvs-works/srdtown/commit/e706539bf7f2d86b21491202d0a4f96edfa3c8ce)]:
  - @srdtown/core@0.2.0
