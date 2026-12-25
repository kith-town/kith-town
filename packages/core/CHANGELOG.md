# @kithtown/core

## 5.5.0

### Minor Changes

- [#563](https://github.com/kith-town/kith-town/pull/563) [`46d169f`](https://github.com/kith-town/kith-town/commit/46d169f97f758fa641afa67d53e1e824e16bacba) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A game site can answer `KithSite.characters`: who plays which character on a linked campaign, asked each time Kith.town shows them, so none is copied and none can be out of date. `charactersOf` checks what it is asked. A site with it needs no `syncKithSeat`. Where a site can't say, a seat and a wiki page have `characterAway`, the site's name, and `<st-wiki>` says the character couldn't be loaded.

- [#560](https://github.com/kith-town/kith-town/pull/560) [`6e0afb4`](https://github.com/kith-town/kith-town/commit/6e0afb422de73ed47231a0f4e29abba6e82cd7f4) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The shared text is shorter and plainer: the Kith.town tab, the link dialog, Safety, the stop sign, sign-in and sign-out, the empty and offline states, the account emails and the privacy page's shared sections. A site whose tests look for the old words changes them. `readReleaseNotes` takes `titles: false`, which leaves out the changes from before the first release note, and `words`, which rewords or drops one already merged. A how-to topic's `lede` can be empty.

- [#562](https://github.com/kith-town/kith-town/pull/562) [`04b34de`](https://github.com/kith-town/kith-town/commit/04b34de468d5b803a60c8680a633fe75e21298c3) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-campaign-people>` puts each player's character first and the player's name under it, with "No character yet" (`no-character-label`) for a player without one. `<st-wiki>` says the same on the page of a player who has no character, which Kith.town now marks with `noCharacter`.

## 5.3.0

### Minor Changes

- [#551](https://github.com/kith-town/kith-town/pull/551) [`2d05048`](https://github.com/kith-town/kith-town/commit/2d0504886d8bcb35d407378a6bcc7bf6ba35e3e9) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A campaign's Kith.town wiki on a game site, to read and to write. `<st-wiki>` (`kithtown/kith/ui/wiki`) draws all of it: pages by kind, search, links, GM notes, pictures, history and the editor. Its `door` is `wikiDoor(url)`, which the site's Worker answers with `answerKithWiki` (`kithtown/kith/worker`). `startWikiPage` begins a page from something the site has, like an NPC. The client has the wiki's calls, and `fakeKith` keeps one.
  
  `signOutHere` now also warns of a wiki page that isn't saved yet, and removes it.

## 5.2.0

### Minor Changes

- [#544](https://github.com/kith-town/kith-town/pull/544) [`aa94071`](https://github.com/kith-town/kith-town/commit/aa940714e711db63057408c801e2c99f3782314b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Four fixes from Kith.town's polish audit. `<st-campaign-row>` says how many seats are open in words under its squares (`seat-label`, `seats-label`, `full-label`). `<st-campaign-card>` and `<st-campaign-row>` take a `heading-level`, so a page's headings skip none. `<st-safety>`'s and `<st-field>`'s fields stand on `--st-field-ground` where a site sets it, and Safety's labels are the size of a form's. The "How to use" index's boxes use `--st-radius-lg`, the corner of a box, not a button's.
  
  Two from Duality.town's. `readerDay` writes a calendar day in the reader's own order, for a page drawn in their browser; `longDay` stays for a page built ahead. `<st-search>` draws its focus ring inside its field, where no box around it can cut it off.
  
  One from SalvageUnion.io's. A "How to use" topic comes in two pieces too, for a page with a side of its own: `howToArticleHtml` for the page and `howToNavHtml` for the side, where it wears the side's roles (`how-to.css`).

## 5.1.0

### Minor Changes

- [#539](https://github.com/kith-town/kith-town/pull/539) [`529bcda`](https://github.com/kith-town/kith-town/commit/529bcda1695b68ee4e2e48590597b16109de3518) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-safety>`: a GM edits a line or veil, or makes it the other kind, and puts back one just removed; anybody adds one in a single step, with common ones to start from; and the list is read again every minute, so a change made on Kith.town or a game site shows on the others. New `change` in `SafetyChange`, `changeLine` on the client, and `conduct` and `box` slots for a site's own.

## 4.1.0

### Patch Changes

- [#535](https://github.com/kith-town/kith-town/pull/535) [`715f0ba`](https://github.com/kith-town/kith-town/commit/715f0badb297d169a041db860365bdf17f35276f) Thanks [@alxjrvs](https://github.com/alxjrvs)! - An account made with Discord or Google can add an email and password. `createAuth` answers `email/add/` (signed in just now: emails a link) and `password/add/` (the link's address and the chosen password), and `<st-sign-in view="add-password">` is the page the link opens (`password.pages.add`, by default `/add-password/`). A site's account page now says that Discord, Google and an email and password are linked on Kith.town.

- [#522](https://github.com/kith-town/kith-town/pull/522) [`cd78eda`](https://github.com/kith-town/kith-town/commit/cd78eda1c3458a330e9995aac27e42c3205df991) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `zoneName` and `zoneLabel` name a time zone by its city alone, "New York (GMT-5)", by the city's present name.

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

- [#498](https://github.com/kith-town/kith-town/pull/498) [`de816f8`](https://github.com/kith-town/kith-town/commit/de816f8d2c8f453c2559933b8b2759a03bd418ee) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `kithSignOutHref` (`kithtown/kith/core`) is gone: signing out of a game site leaves the others signed in. The Kith.town page it went to only sends people back now, so a site that still calls it takes the trip out of its sign-out.

### Patch Changes

- [#507](https://github.com/kith-town/kith-town/pull/507) [`7d3f3e0`](https://github.com/kith-town/kith-town/commit/7d3f3e09f02c30d424a595f9da3baa346d9bc5d1) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A game site's "How to use" page on Kith.town says where its campaign's schedule is: the campaign page's Kith.town tab.

## 3.12.0

### Minor Changes

- [#466](https://github.com/kith-town/kith-town/pull/466) [`82ca6ac`](https://github.com/kith-town/kith-town/commit/82ca6acdaeef04a016f856a846bc34fa3ddb33e9) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `st-safety` is a campaign's Safety tab on a game site: what the stop sign does, its lines and veils, its codes of conduct and a suggestion box. `kithSafety` and `safetyChangeOf` (`kith/worker`) are the site's way to Kith.town for it, and `KithClient` has `lines`, `addLine`, `removeLine`, `conduct` and `suggest`.

## 3.10.0

### Patch Changes

- [#452](https://github.com/kith-town/kith-town/pull/452) [`dc3481d`](https://github.com/kith-town/kith-town/commit/dc3481d5bbbbc86d9abadc8f62849e8896f8f7a5) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A game site's Kith.town page (`kithTopic`) no longer says a campaign's invites live only on Kith.town: each site has its own.

## 3.7.0

### Minor Changes

- [#425](https://github.com/kith-town/kith-town/pull/425) [`6b000ef`](https://github.com/kith-town/kith-town/commit/6b000ef54fb0b5e817a8e204edc6849f5471ea53) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A site's "How to use" section: `@kithtown/core/how-to` turns its topics into the section's pages (`howToIndexHtml`, `howToTopicHtml`) and checks them (`howToProblems`, `howToLinks`), with the stop sign's page written once (`stopSignTopic`) and a game site's page on Kith.town (`kithTopic`, in `@kithtown/core/kith`). `@kithtown/ui/how-to.css` is its look, which holds over a site's bare `h2`, `p` and `a` rules.

## 3.5.0

### Minor Changes

- [#410](https://github.com/kith-town/kith-town/pull/410) [`548ec55`](https://github.com/kith-town/kith-town/commit/548ec55abf05f86e2da9f57dc4e09010e2ff0d58) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Staging: with `site.staging`, `deployPreset` builds and deploys the site's `env.staging` when `TARGET=staging`, on a database of its own, and refuses rather than fall back to production. `site.builtConfig` makes a deploy check which Worker the build is for. A build that sets `KITH_ORIGIN` links to that Kith.town (`KITH_SITE`) instead of the live one. `postToWebhook`, and `createRelay`'s `webhook`, send every post of a staging bot to one channel.

### Patch Changes

- [#409](https://github.com/kith-town/kith-town/pull/409) [`6c6e9fa`](https://github.com/kith-town/kith-town/commit/6c6e9faae1ac1667e6880380fe74c5e17e07c6b5) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The shared CI and about repos moved from `jrvs-works` to `alxjrvs`: new sites call `alxjrvs/ci`, and the "About the dev" text is read from its new address.

## 3.4.0

### Minor Changes

- [#398](https://github.com/kith-town/kith-town/pull/398) [`3f59a8c`](https://github.com/kith-town/kith-town/commit/3f59a8c16e0fa1cdcacd2e2d2c364becd7790f6e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Signing in and out across sites.
  
  - `kithSignOutHref(site, to)` (`kithtown/kith/core`): where a site that signs in through Kith.town sends the browser after signing a player out, so the Kith.town session its Discord or Google sign-in opened ends too. Go there with `location.assign` once `signOutHere` answers `signed-out`.
  - The emailed confirm and reset links carry the page the visitor was on, so an invite survives making an account.
  - `HandOffConfig.siteNames`: an email a sibling asked for names that sibling first.
  - `HandOffConfig.usernameOf`: a `claimWaiting` site hands over what was made ahead for a player on their first visit, without a second Discord sign-in.
  - "Continue with Discord" and "Continue with Google" work even where an unconfirmed sign-up is still open on the central site.

## 3.3.0

### Minor Changes

- [#399](https://github.com/kith-town/kith-town/pull/399) [`8f1f448`](https://github.com/kith-town/kith-town/commit/8f1f44891925d77d45c2f63420ae289ead0c74df) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `longDay` in core writes a day one way on every site ("22 December 2026"). The sign-in form, the campaign layout and the sheet fill their column. The "Run on Kith.town" link reads in the words' own colour. Curly apostrophes, and "campaign" for "table", in the words people read.

### Patch Changes

- [#397](https://github.com/kith-town/kith-town/pull/397) [`f6998b0`](https://github.com/kith-town/kith-town/commit/f6998b0161a8eb217f8992b5ee237b7327bdc7e5) Thanks [@alxjrvs](https://github.com/alxjrvs)! - "Campaign" where Kith.town's words said "table": the API's descriptions, and the reminders `privacyBasics` names.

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

## 2.28.0

### Minor Changes

- [#368](https://github.com/kith-town/kith-town/pull/368) [`35c163f`](https://github.com/kith-town/kith-town/commit/35c163f70e7e27ebde95e13eccf86bb23705852c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SalvageUnion.io's tooling, now the kit's. `@kithtown/astro`: `csp: { hashInlineScripts: true }` names every inline script the pages run by hash in `_headers`' `script-src`, so a site's CSP needs no `'unsafe-inline'`; `<Head>` takes `jsonLd`, `breadcrumbs` and `speculation`, and `@kithtown/astro/head` gives `headScripts`, `jsonLdScript`, `breadcrumbList` and `speculationRules` for other renderers. `@kithtown/gates`: the `workers` gate (every Worker of one shape, Logs, Issues and source maps on), the `bundleSize` gate, `deployPreset` (a site's whole Workers Builds command table from its settings), and `bundleBudget` and `timingBudget` in `@kithtown/gates/playwright`. `@kithtown/rules`: `find --only=<words>` and `--all`, `--raw` falling back to a text's flow layer, a hyphen split across a column break rejoined, and no hits before a text's first page. `@kithtown/core`: `findSlugCollisions` names rows with `labelOf`. New sites get the strict CSP, speculation rules and a bundle budget.

## 2.27.0

### Patch Changes

- [#347](https://github.com/kith-town/kith-town/pull/347) [`323d778`](https://github.com/kith-town/kith-town/commit/323d778b298a92b3c1a700a6fad4e8bd2282c0bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - docs: the framework is the Kith Framework; Kith.town is the site, the campaign hub at kith.town. Package descriptions, READMEs and a new site's README and AGENTS.md say so. Changelogs drop the empty entries every fixed-group release left behind.

## 2.25.0

### Minor Changes

- [#325](https://github.com/kith-town/kith-town/pull/325) [`383bd23`](https://github.com/kith-town/kith-town/commit/383bd236853f0f72fce84c0a0cd5387ac6548763) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The privacy pieces have their own entry, `@kithtown/core/privacy` (`kithtown/core/privacy`), so a site's browser code that imports `kithAccountSettings` keeps it in that page's chunk instead of the chunk every page shares. `kithtown` now carries core's subpaths under `kithtown/core/<name>`. The root still exports them too.

## 2.24.0

### Minor Changes

- [#324](https://github.com/kith-town/kith-town/pull/324) [`8d79ec1`](https://github.com/kith-town/kith-town/commit/8d79ec1ee212a57a5fd623ec68fa5f14f10efeca) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `privacyBasics({ site, contact, signIn })` gives the privacy sections every family site says the same way (who runs it, email, what it never does, your rights, children, changes), and `kithAccountSettings(site)` the words a site's settings show for what lives on Kith.town (`KITH_ACCOUNT_URL`). A new site from `bun create kithtown` gets a `/privacy/` page built on them.

## 2.20.0

### Minor Changes

- [#284](https://github.com/kith-town/kith-town/pull/284) [`aa225ab`](https://github.com/kith-town/kith-town/commit/aa225abf28dbe3cb4798589e9f8f0ca3ed1621f9) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `loadAbout()` reads Jrvs's "About the dev" bio from jrvs-works/about at build, parsed into a heading and paragraphs of text and link runs for a site to render in its own look; offline it falls back to the kit's copy. `parseAbout` holds a file to the shape.

## 2.16.0

### Minor Changes

- [#259](https://github.com/kith-town/kith-town/pull/259) [`2da6fd8`](https://github.com/kith-town/kith-town/commit/2da6fd8662cdfb1245fd3486678087b02034d288) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A web SRD is a rules source. `GameConfig.rules` takes `{ web }` (an SRD of open web pages, checked as a URL) beside a private rules repo, with `isWebRules` to tell them apart. The new `@kithtown/rules/web` (`kithtown/rules/web`) imports one: `importWebSrd` fetches each page once into a cache and turns its text into Markdown (art left out, links between pages pointed at the site's own routes), and `writeWebExtract` writes the page-marked extract `kithtown-rules find` searches. Its HTML and Markdown libraries are optional peers, loaded only by that subpath.

## 2.14.0

### Minor Changes

- [#235](https://github.com/kith-town/kith-town/pull/235) [`6c1fbf1`](https://github.com/kith-town/kith-town/commit/6c1fbf19c5880ba3a982e2a4401c4584c2e6997c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Game packs: `@kithtown/core` has the pack envelope (`PackMeta` with a `LicenceTick`), why a pack cannot be listed for everyone yet (`packListingRefusals`, `isPackListed`), the licence tick's words and report reasons. `@kithtown/worker/packs` is a site's pack shelf in D1 (`packShelf`, `packShelfSql`): the listing, one report per reader, a site admin's hide, dismiss and queue, and an account's export and removal. A site with older tables names its own and keeps its data.

## 2.13.0

### Minor Changes

- [#222](https://github.com/kith-town/kith-town/pull/222) [`fe99ce9`](https://github.com/kith-town/kith-town/commit/fe99ce924c380ec00c547954e5b8ec22561f7251) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Link codes: one way to carry a value whole in a link. `encodeLinkCode` / `decodeLinkCode` (plain base64url JSON, synchronous, as Vellum's `?c=` always was) and `packLinkCode` / `unpackLinkCode` (deflated, as scoundrel.town's share fragments were; `unpackLinkCode` reads both forms). `streamCharacter` and `vellumUrl` build the link that opens a sheet's Daggerheart character in Vellum.

## 2.9.1

### Patch Changes

- [#208](https://github.com/kith-town/kith-town/pull/208) [`c053c16`](https://github.com/kith-town/kith-town/commit/c053c16694b5d002cfa8b5659e28353ae07fe1ec) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `suggestSearchQuery` joins a split, slipped name beside a known word when the slipped word has no fix of its own ("rail gunn" for Railgun beside a Rail Rifle). A slip that can be fixed alone is still fixed alone.

## 2.8.0

### Minor Changes

- [#203](https://github.com/kith-town/kith-town/pull/203) [`89ff35a`](https://github.com/kith-town/kith-town/commit/89ff35ad1e50aae0dd68b084fa687550f517f8e7) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Search ranking: `tokenizeSearchQuery`, `matchSearchTokens`, `scoreSearchMatch` and `suggestSearchQuery`, so every matcher on a site (a browser index, a server walk) ranks a hit the same way. A game passes its aliases and kind boosts as `SearchRanking`.

## 2.0.0

### Major Changes

- [#160](https://github.com/kith-town/kith-town/pull/160) [`a0d4ca3`](https://github.com/kith-town/kith-town/commit/a0d4ca36e4ec03d77d85a72307671386071927bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SRD.town is now Kith.town. Every package moves to a new name: `srdtown` is now `kithtown`, `@srdtown/*` is `@kithtown/*`, and `@srdtown/kith` (Kith's /v1 client) is `@kithtown/client`. The CLIs `srdtown-gates` and `srdtown-rules` are `kithtown-gates` and `kithtown-rules` (`kithtown gates|rules`). `<st-srdtown-stamp>` is `<st-kithtown-stamp>`, now Kith's round table and "Kith.town", linking to dev.kith.town, and the footer's `srdtown-stamp` part is `kithtown-stamp`. `/api/info.json` sends `kithtown: { compat }`; `parseApiInfo` still reads a 1.x site's `srdTown`. The old packages are deprecated with a pointer here. To move a site: swap the dependency and imports (`srdtown/ui/button` becomes `kithtown/ui/button`), the bin names, and any `st-srdtown-stamp` tag.

## 1.3.0

### Patch Changes

- [#132](https://github.com/SRD-town/srdtown/pull/132) [`47ccab2`](https://github.com/SRD-town/srdtown/commit/47ccab2543429e9ccf67118c15f8593c0202eaed) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Point the repository links at the new GitHub home, SRD-town/srdtown.

## 1.1.0

### Patch Changes

- [#125](https://github.com/jrvs-works/srdtown/pull/125) [`69c7013`](https://github.com/jrvs-works/srdtown/commit/69c701371d568a1350548a0dc5f4598f18acade2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The kit's name in the READMEs is now SRD.town. Package names stay `@srdtown/*`.

## 1.0.0

### Major Changes

- [#111](https://github.com/jrvs-works/srdtown/pull/111) [`0a96b77`](https://github.com/jrvs-works/srdtown/commit/0a96b77fdfa185fc998b4e854b66130f9eb2190b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SrdTown 1.0. The Stage 1 exit check passed: SalvageUnion.io and Duality Town run on the kit with builds identical to before it. From 1.0 on, the packages follow semver, so a breaking change needs a major version and sites can take minor and patch updates automatically. No code changes in this release.

## 0.17.0

### Minor Changes

- [#65](https://github.com/jrvs-works/srdtown/pull/65) [`b07e0b8`](https://github.com/jrvs-works/srdtown/commit/b07e0b8fc43ce298967072a2bc01caacaa17f1bf) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Derived share links: a Public flag's `Visibility` (`private`, `game`, `link`, from `visibilityOf`) and a link worked out from a thing's id and name (`sharePath('pilot', id, 'Rook Vance')` is `/p/pilot/rook-vance-0a1b2c3d4e5f`), read back with `parseShareSegment` and `segmentNames`. The model SalvageUnion.io's public sheets use, alongside the worker's token shares.

## 0.4.0

### Patch Changes

- [#22](https://github.com/jrvs-works/srdtown/pull/22) [`964b92a`](https://github.com/jrvs-works/srdtown/commit/964b92a00a952ad73f6099a9ef420927740c6c47) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `wordDiff` reads a changed phrase as one removal and one addition: a space kept between two changes no longer splits them into separate runs.

## 0.2.0

### Minor Changes

- [#10](https://github.com/jrvs-works/srdtown/pull/10) [`e706539`](https://github.com/jrvs-works/srdtown/commit/e706539bf7f2d86b21491202d0a4f96edfa3c8ce) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Add the dataset checks and editions to `@srdtown/core`. Checks report one `Diagnostic` shape: `findDuplicateIds`, `findSlugCollisions`, `findBrokenLinks`, `findSelfCitations`, `findDuplicateKeys` (keys written twice in a JSON file's text) and `validateCollections` (any Standard Schema: zod, valibot, arktype), with `selectChecks` for `--only=` and `formatDiagnostics`. Editions: snapshots of past editions (`snapshotOf`, `fromSnapshot`, `orderEditions`, `editionPairs`), entity and edition diffs (`diffEntity`, `diffCollection`, `diffEditions`, `wordDiff`), and the errata ledger (`parseErrataLedger`, `errataFor`, `brokenErrata`). No new dependencies.

## 0.1.0

### Minor Changes

- First release of `@srdtown/core`: source citations, slugs and entity paths, the `GameConfig` contract (books, editions, licence manifest) with `defineGame`, and the game registry.
