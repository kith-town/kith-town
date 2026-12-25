# @kithtown/bot

## 5.5.0

### Minor Changes

- [#560](https://github.com/kith-town/kith-town/pull/560) [`6e0afb4`](https://github.com/kith-town/kith-town/commit/6e0afb422de73ed47231a0f4e29abba6e82cd7f4) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The shared text is shorter and plainer: the Kith.town tab, the link dialog, Safety, the stop sign, sign-in and sign-out, the empty and offline states, the account emails and the privacy page's shared sections. A site whose tests look for the old words changes them. `readReleaseNotes` takes `titles: false`, which leaves out the changes from before the first release note, and `words`, which rewords or drops one already merged. A how-to topic's `lede` can be empty.

## 5.2.1

### Patch Changes

- [#549](https://github.com/kith-town/kith-town/pull/549) [`9ccdfc6`](https://github.com/kith-town/kith-town/commit/9ccdfc6cf15ef9048957f43e2982bf671a58e7ed) Thanks [@alxjrvs](https://github.com/alxjrvs)! - On RANDSUM 10.1.

## 5.2.0

### Minor Changes

- [#546](https://github.com/kith-town/kith-town/pull/546) [`9398e54`](https://github.com/kith-town/kith-town/commit/9398e541d3b80a47228001c8c47b4ee504d890b1) Thanks [@alxjrvs](https://github.com/alxjrvs)! - On RANDSUM 10. `rollNotation` says in RANDSUM's words why dice can't be rolled (`5d3U`: "5 dice cannot all differ on a die of 3 faces."), and still takes only dice added or taken away: RANDSUM's new `(1d8+4)*2` and `1d6*1d6` are refused with that reason.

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

- [#504](https://github.com/kith-town/kith-town/pull/504) [`29cabb4`](https://github.com/kith-town/kith-town/commit/29cabb46e91c5c031b08744ed93e5455527c2180) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The bot's dice come from `@randsum/roller` 7.1 and `@randsum/discord` 0.4.3. Modifiers now apply in the order they are written, and Foundry's spellings roll too (`2d20kh1`, `4d6dl1`, `3d6x`). Arithmetic goes last: `4d6L+2` rolls, and `4d6+2L` is refused with a reply that says to put the `+2` last.

- [#501](https://github.com/kith-town/kith-town/pull/501) [`6f29d69`](https://github.com/kith-town/kith-town/commit/6f29d6946732120f22c6a14cbd49aa51a1884af8) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A script that fails to load while the browser is offline no longer reloads the page (`installChunkRecovery`). The import rejects, and the page stays open. Errors from a wallet's injected `window.ethereum` are dropped on every site, so a site need not list them itself.
  
  The bot's dice come from `@randsum/roller` 6.1 and `@randsum/discord` 0.4, so a site on roller 6 no longer installs two of them.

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

## 3.8.0

### Minor Changes

- [#442](https://github.com/kith-town/kith-town/pull/442) [`9c29921`](https://github.com/kith-town/kith-town/commit/9c29921ddfc143325c20c814146f2086d205971a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A site can call its stop sign the X Card: `x-card` on `<st-stop-sign>` and `<st-stop-notice>`, and `{ xCard: true }` after the game in the bot's stop sign words. The question credits the X-Card by John Stavropoulos.

## 3.7.0

### Minor Changes

- [#438](https://github.com/kith-town/kith-town/pull/438) [`4037182`](https://github.com/kith-town/kith-town/commit/403718202e7f9c0040661e0a87a407ebefaa9427) Thanks [@alxjrvs](https://github.com/alxjrvs)! - One stop sign for every site, kept by Kith.town. `<st-stop-sign>` is the red round button floating at the lower left of a campaign's pages (`games` where a page is about more than one; `--st-stop-sign-lift` raises it over a bar at the foot), and `<st-stop-notice>` is the pause while it is up, with who pressed it shown to the GM alone, when they ask. `client.stop(slug, id?)` now reaches Kith.town, which refused every press sent through a site's gateway; `client.stopSign(slug)` reads the sign and `client.resume(slug, ids?)` takes it down. `kithtown/kith/worker` gains the rules a site's room keeps its copy by (`pressStop`, `liftStop`, `stopSeen`, `hearKithStop`), `tellStop`, `resumeKithStop`, and `KithSite.linked` and `KithSite.stopped`, which Kith.town calls whenever a campaign's sign goes up or comes down. `kithtown/bot/stop-sign` adds `stopResumedContent`.

## 3.5.0

### Minor Changes

- [#410](https://github.com/kith-town/kith-town/pull/410) [`548ec55`](https://github.com/kith-town/kith-town/commit/548ec55abf05f86e2da9f57dc4e09010e2ff0d58) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Staging: with `site.staging`, `deployPreset` builds and deploys the site's `env.staging` when `TARGET=staging`, on a database of its own, and refuses rather than fall back to production. `site.builtConfig` makes a deploy check which Worker the build is for. A build that sets `KITH_ORIGIN` links to that Kith.town (`KITH_SITE`) instead of the live one. `postToWebhook`, and `createRelay`'s `webhook`, send every post of a staging bot to one channel.

## 2.29.1

### Patch Changes

- [#372](https://github.com/kith-town/kith-town/pull/372) [`0c876e2`](https://github.com/kith-town/kith-town/commit/0c876e25a1213160356f7d57ec61072807cb7ef7) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Every call the bot package makes to Discord names itself with the User-Agent Discord asks for (`DiscordBot (url, version)`).

## 2.29.0

### Minor Changes

- [#370](https://github.com/kith-town/kith-town/pull/370) [`136079c`](https://github.com/kith-town/kith-town/commit/136079c941ad864f55dbaaebeea64642c551e460) Thanks [@alxjrvs](https://github.com/alxjrvs)! - What the sites needed to come back onto the kit. `@kithtown/bot/rest`: `discordRest(token, { retries })`, a bot's own calls to Discord's REST API over `fetch` alone (each attempt timed out, a POST never sent twice after a server error), and `DiscordRestError` for a refusal. `deployCommands` now times out and tries again after a server error or a dropped connection. `@kithtown/ui`: `<st-page native>`, the page shell around a site's own header, `<main>` and footer, with its layout in `@kithtown/ui/page.css` so it needs no script; `st-page` prints as a plain block. `@kithtown/gates/biome`: the one code format every Kith Framework repo extends. New sites extend it, on Bun 1.4.5.

## 2.28.0

### Minor Changes

- [#365](https://github.com/kith-town/kith-town/pull/365) [`2791067`](https://github.com/kith-town/kith-town/commit/279106771516be4902b2941b2ab0ed02fd7d33d1) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kit hygiene. `@kithtown/ui/lantern` and `@kithtown/ui/themes/lantern.css` ship Lantern, Kith.town's theme, dark and light, from one source; the Kith section's inner surface now uses Lantern's sunken (`#100a07`). The React, Vue, Astro and Svelte wrappers are written from `elements.json`: every wrapper now takes each prop with `| undefined`, Vue's checkbox, radio and radio group take `aria-label`, Astro's account menu and sign-in take the props they were missing, and Astro's types match the elements' (`Space`, now exported from box, stack, cluster and grid). `@kithtown/bot` re-exports `@randsum/discord` by name instead of `export *`, so a RANDSUM release changes the kit only through a kit change. The worker's sign-in is split into parts, with no change to its API.

## 2.27.0

### Patch Changes

- [#345](https://github.com/kith-town/kith-town/pull/345) [`2cb7c1e`](https://github.com/kith-town/kith-town/commit/2cb7c1e5d3fd4ae71677f6f23d9f3e48f2c71bbd) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A new site's gates now include `no-rules-text`, so private rules text can't be committed from day one. The term finder's examples use an invented game.

## 2.26.2

### Patch Changes

- [#340](https://github.com/kith-town/kith-town/pull/340) [`134a662`](https://github.com/kith-town/kith-town/commit/134a6620701b5774292d9d5a5727665be2e8189a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `botFooter` and `ROLLS_BY_RANDSUM` spell the dice credit "Rolls by RANDSUM", matching the sites' footer stamp: a card now ends "salvageunion.io || Rolls by RANDSUM".

## 2.13.0

### Minor Changes

- [#219](https://github.com/kith-town/kith-town/pull/219) [`334ea8e`](https://github.com/kith-town/kith-town/commit/334ea8ea99e7e697c5bdf73df73d37a44bde476e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `@kithtown/bot/verify`, `@kithtown/bot/custom-id` and `@kithtown/bot/deploy-commands`: the request check, component ids and command registration on entries that load no Discord library, for a Worker that answers interactions without building cards (Kith). `verifyDiscordRequest` there is the same check as the root's (`@randsum/discord`'s), five-minute window included.

- [#223](https://github.com/kith-town/kith-town/pull/223) [`2dccbf9`](https://github.com/kith-town/kith-town/commit/2dccbf91fc5d2a1b9ccdbe2ec7c532c76c5c61f5) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `@kithtown/bot/relay`: a site posting into its table's bound Discord channel through its own bot. The bot's end is `createRelay({ token, design, routes })`, a fetch handler for its relay entrypoint that posts the stop sign, the GM's alert and the table's events in the bot's own design (plus any game route, such as a roll card), pinging nobody and answering every failure in words. The site's end is `relayClient(binding)` with `stop`, `alert`, `events` and `post`. The wire (paths, requests, `RelayPostResult`, the alert and events caps with `alertText` and `eventLines`) is shared, and the module loads no Discord library.

## 2.6.0

### Minor Changes

- [#198](https://github.com/kith-town/kith-town/pull/198) [`3a8da57`](https://github.com/kith-town/kith-town/commit/3a8da57a6c99adad5ad9984d345c318c459b21a0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `@kithtown/bot/components`: Discord's Components V2 as plain data (`toComponentsV2`) and a page's Component Embed (`componentEmbedJson`, `fitsComponentEmbed`, `COMPONENT_EMBED_MAX_BYTES`, `escapeJsonForScript`), loading no Discord library. `componentEmbedScript(json)` in `@kithtown/astro/head` (and `<Head componentEmbed>`) writes it in `<script id="discord:component-embed">`.

## 2.3.0

### Minor Changes

- [#189](https://github.com/kith-town/kith-town/pull/189) [`464eda4`](https://github.com/kith-town/kith-town/commit/464eda43a99d132ffd083cd99904c3f1fd57a9f5) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Moves to `@randsum/discord` 0.3.0: `verifyDiscordRequest` now refuses a signed request whose timestamp is more than five minutes from now (a replay), and the kit re-exports `TIMESTAMP_WINDOW_SECONDS`, `SIGNATURE_HEADER` and `TIMESTAMP_HEADER`. Sites can drop their own copies of `verify.ts`.

## 2.1.0

### Minor Changes

- [#181](https://github.com/kith-town/kith-town/pull/181) [`e973451`](https://github.com/kith-town/kith-town/commit/e973451356d0a32cb29ff93901b5003e92427d9b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `@kithtown/bot/credit` (and `kithtown/bot/credit`): the bot footer and credits (`botFooter`, `sourceField`, `ROLLS_BY_RANDSUM`, `JRVS_WORKS`, the deprecated `familyCredit` and `CreditOptions`) on their own, with no import of `@randsum/discord`. A site's web code, or a workerd test, can build a card's footer without loading Discord's builders, which fail to load in workerd.

- [#176](https://github.com/kith-town/kith-town/pull/176) [`8026591`](https://github.com/kith-town/kith-town/commit/8026591c58a2658d960b6b6c223c7a5a2ac76409) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `stopSignWords(game)` and `stopSignContent(game)`: the stop sign's words in Discord, the same on every bot (who pressed it is never said, nor why). Also at `@kithtown/bot/stop-sign` (`kithtown/bot/stop-sign`), with no Discord library behind it. Kith's own alert now uses them.

## 2.0.0

### Major Changes

- [#160](https://github.com/kith-town/kith-town/pull/160) [`a0d4ca3`](https://github.com/kith-town/kith-town/commit/a0d4ca36e4ec03d77d85a72307671386071927bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SRD.town is now Kith.town. Every package moves to a new name: `srdtown` is now `kithtown`, `@srdtown/*` is `@kithtown/*`, and `@srdtown/kith` (Kith's /v1 client) is `@kithtown/client`. The CLIs `srdtown-gates` and `srdtown-rules` are `kithtown-gates` and `kithtown-rules` (`kithtown gates|rules`). `<st-srdtown-stamp>` is `<st-kithtown-stamp>`, now Kith's round table and "Kith.town", linking to dev.kith.town, and the footer's `srdtown-stamp` part is `kithtown-stamp`. `/api/info.json` sends `kithtown: { compat }`; `parseApiInfo` still reads a 1.x site's `srdTown`. The old packages are deprecated with a pointer here. To move a site: swap the dependency and imports (`srdtown/ui/button` becomes `kithtown/ui/button`), the bin names, and any `st-srdtown-stamp` tag.

## 1.4.0

### Minor Changes

- [#157](https://github.com/SRD-town/srdtown/pull/157) [`ad9c377`](https://github.com/SRD-town/srdtown/commit/ad9c377d8c94d5f2c51c08e161f1e28c8a3a8279) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `botFooter(site)` and `sourceField(citation)`: a bot card ends on "salvageunion.io || Rolls by Randsum", the site that summoned it, with the rules source in its own field above. `familyCredit` is deprecated.

## 1.3.0

### Minor Changes

- [#141](https://github.com/SRD-town/srdtown/pull/141) [`21bfa60`](https://github.com/SRD-town/srdtown/commit/21bfa6019ddff761a4f26a783d667d4c1509dcb2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `deployCommands` and `deployCommandsFromEnv`: the one `commands:register` every site's deploy runs. One PUT of the whole set of Discord JSON, globally, signed in with a bot token or the OAuth client; `--guild` registers on one server, `--clear-guild` empties that server's own set after a global register, and `--clear` removes the global set.

### Patch Changes

- [#132](https://github.com/SRD-town/srdtown/pull/132) [`47ccab2`](https://github.com/SRD-town/srdtown/commit/47ccab2543429e9ccf67118c15f8593c0202eaed) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Point the repository links at the new GitHub home, SRD-town/srdtown.

## 1.0.0

### Major Changes

- [#111](https://github.com/jrvs-works/srdtown/pull/111) [`0a96b77`](https://github.com/jrvs-works/srdtown/commit/0a96b77fdfa185fc998b4e854b66130f9eb2190b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SrdTown 1.0. The Stage 1 exit check passed: SalvageUnion.io and Duality Town run on the kit with builds identical to before it. From 1.0 on, the packages follow semver, so a breaking change needs a major version and sites can take minor and patch updates automatically. No code changes in this release.

## 0.5.0

### Minor Changes

- [#30](https://github.com/jrvs-works/srdtown/pull/30) [`b92afbe`](https://github.com/jrvs-works/srdtown/commit/b92afbed936b21cb583cfa3b2395c9f5d360722e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `familyCredit()`, `ROLLS_BY_RANDSUM` and `JRVS_WORKS`: the one credit line every JRVS.works bot ends its cards on, so each bot keeps its own design and still reads as one family.

## 0.4.1

### Patch Changes

- [#28](https://github.com/jrvs-works/srdtown/pull/28) [`a6c01bb`](https://github.com/jrvs-works/srdtown/commit/a6c01bb79fe336eb027b867fa26813518f73027b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `createTermFinder` finds names with their own punctuation (`Light & Flame`, `Warden: Ember-Born`, `Will-O'-Wisp`). A message may space the punctuation between a name's words differently (`Light&Flame`) or leave it out (`warden ember-born`), as before; hyphens and apostrophes inside a word stay as written; a name typed exactly as another is written finds that other one. The Unicode hyphens (U+2010, U+2011) read as a hyphen and the no-break spaces (U+00A0, U+202F) as a space. Punctuation the name does not have, en and em dashes included, still ends a name.

## 0.2.0

### Minor Changes

- [#5](https://github.com/jrvs-works/srdtown/pull/5) [`553d288`](https://github.com/jrvs-works/srdtown/commit/553d288126778f6863f1ec091bf99cb9fb5afae4) Thanks [@alxjrvs](https://github.com/alxjrvs)! - First release of `@srdtown/bot`, on `@randsum/discord` (re-exported whole, so sites never import it directly): component ids with retired actions and payload fields, the /bot page's command list and sample replies as generated modules, capped free-form dice on `@randsum/roller`, and a term finder for "Look up" message menus.
