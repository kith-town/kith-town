# @kithtown/gates

## 5.5.0

No changes in this release.

## 5.4.0

### Minor Changes

- [#558](https://github.com/kith-town/kith-town/pull/558) [`98ec79e`](https://github.com/kith-town/kith-town/commit/98ec79e58b8037ca6068bd9571a8c659f9f2276c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A page stays styled through a deploy. `kithtown gates carry-assets` (`site.carry` in `deployPreset`) keeps the last release's hashed files in the next one for a day, and `firstLoadHeadScript()` reloads a page whose own stylesheet or script a deploy is still bringing.

## 4.1.0

### Minor Changes

- [#530](https://github.com/kith-town/kith-town/pull/530) [`4c2f776`](https://github.com/kith-town/kith-town/commit/4c2f776112b4aa72ee4b7fd6f63b08ba9f341bd3) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `styleScale` is a built-in gate that fails a text size outside the site's own scale and, if the site lists them, a gap or a corner too. The scale is the site's setting: `styleScale({ text: { tokens: ['--text-ui', …] }, floor, profiles })`.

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

## 3.14.0

### Patch Changes

- Updated dependencies [[`db48531`](https://github.com/kith-town/kith-town/commit/db485313f306e2b497160dc04feef653323d84f4)]:
  - @kithtown/worker@3.14.0

## 3.13.0

### Patch Changes

- Updated dependencies [[`94e2906`](https://github.com/kith-town/kith-town/commit/94e2906b6d06d72bac6ba3719cd213cdb67f1539), [`3239b8f`](https://github.com/kith-town/kith-town/commit/3239b8f1158741a22a78f040db2dd717c39857e5)]:
  - @kithtown/worker@3.13.0

## 3.12.0

### Patch Changes

- Updated dependencies [[`82ca6ac`](https://github.com/kith-town/kith-town/commit/82ca6acdaeef04a016f856a846bc34fa3ddb33e9)]:
  - @kithtown/worker@3.12.0

## 3.11.0

### Minor Changes

- [#456](https://github.com/kith-town/kith-town/pull/456) [`2f4e0de`](https://github.com/kith-town/kith-town/commit/2f4e0deb5f19e852351ddc1bf4f53c8c39fe46e7) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The `workers` gate reads a Worker's `cloudflare.config.ts` as well as `wrangler.jsonc`.

### Patch Changes

- Updated dependencies []:
  - @kithtown/worker@3.11.0

## 3.10.0

### Minor Changes

- [#449](https://github.com/kith-town/kith-town/pull/449) [`9933910`](https://github.com/kith-town/kith-town/commit/9933910fefb48b67870fa91c40c42fd034e1b126) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `deployPreset({ cf: true })` builds, migrates and deploys a site and its bot with Cloudflare's `cf` from `cloudflare.config.ts`, and the `observability` gate reads that file as well as `wrangler.jsonc`.

### Patch Changes

- Updated dependencies [[`c02fc7c`](https://github.com/kith-town/kith-town/commit/c02fc7cca100a1eb74d450720c4ca0e348331df3), [`1670bed`](https://github.com/kith-town/kith-town/commit/1670bed01f38b081e35c479fa336d5cd943523c9), [`9933910`](https://github.com/kith-town/kith-town/commit/9933910fefb48b67870fa91c40c42fd034e1b126)]:
  - @kithtown/worker@3.10.0

## 3.8.0

### Patch Changes

- Updated dependencies [[`9da02c4`](https://github.com/kith-town/kith-town/commit/9da02c44a5a407635074740f0dbc2a06e9e6131c)]:
  - @kithtown/worker@3.8.0

## 3.7.0

### Patch Changes

- Updated dependencies [[`4037182`](https://github.com/kith-town/kith-town/commit/403718202e7f9c0040661e0a87a407ebefaa9427), [`364b366`](https://github.com/kith-town/kith-town/commit/364b3663b821b37a8394d8cbc87b5ab83f46cd0e)]:
  - @kithtown/worker@3.7.0

## 3.6.0

### Patch Changes

- [#415](https://github.com/kith-town/kith-town/pull/415) [`321271c`](https://github.com/kith-town/kith-town/commit/321271ca30cefc2c7e81a09491e7d429eed6933d) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `deployPreset` refuses three deploys that could have reached production by mistake: `deploy` and `deploy-bot` with `TARGET=preview`, a site with `builtConfig` but no `site.worker` to check its build against, and a staging `deploy-bot` with no `bot.stagingWorker`.
- Updated dependencies [[`147c0bc`](https://github.com/kith-town/kith-town/commit/147c0bc10b9b4ad2f51f37e5d74a15142f606d16)]:
  - @kithtown/worker@3.6.0

## 3.5.0

### Minor Changes

- [#410](https://github.com/kith-town/kith-town/pull/410) [`548ec55`](https://github.com/kith-town/kith-town/commit/548ec55abf05f86e2da9f57dc4e09010e2ff0d58) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Staging: with `site.staging`, `deployPreset` builds and deploys the site's `env.staging` when `TARGET=staging`, on a database of its own, and refuses rather than fall back to production. `site.builtConfig` makes a deploy check which Worker the build is for. A build that sets `KITH_ORIGIN` links to that Kith.town (`KITH_SITE`) instead of the live one. `postToWebhook`, and `createRelay`'s `webhook`, send every post of a staging bot to one channel.

### Patch Changes

- Updated dependencies []:
  - @kithtown/worker@3.5.0

## 3.4.0

### Patch Changes

- Updated dependencies [[`6d42ea9`](https://github.com/kith-town/kith-town/commit/6d42ea9eb99a2148fcd6901fb132226f5bf46351), [`b8554b0`](https://github.com/kith-town/kith-town/commit/b8554b02980c81463198b41944f988ce6fff993d), [`1f563f0`](https://github.com/kith-town/kith-town/commit/1f563f0ca86cdf1db1865d104a1bb8671ccbb223), [`3f59a8c`](https://github.com/kith-town/kith-town/commit/3f59a8c16e0fa1cdcacd2e2d2c364becd7790f6e), [`7742f90`](https://github.com/kith-town/kith-town/commit/7742f90a7b088177ead9493398ce4a6c32025a64)]:
  - @kithtown/worker@3.4.0

## 3.3.0

### Patch Changes

- Updated dependencies [[`8f1f448`](https://github.com/kith-town/kith-town/commit/8f1f44891925d77d45c2f63420ae289ead0c74df)]:
  - @kithtown/worker@3.3.0

## 3.2.0

### Patch Changes

- Updated dependencies [[`b6d096d`](https://github.com/kith-town/kith-town/commit/b6d096de79bc928a15d2bbfa013de98df54a8248), [`69878a6`](https://github.com/kith-town/kith-town/commit/69878a6b47deb2c114b9588b368370a653875ca6)]:
  - @kithtown/worker@3.2.0

## 3.1.0

### Minor Changes

- [#381](https://github.com/kith-town/kith-town/pull/381) [`0f3bb0c`](https://github.com/kith-town/kith-town/commit/0f3bb0c86599c2d8378905b2df1c140567a4177f) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `needlessScroll` reads what a page draws, through shadow roots, not `main`'s own children: it now finds empty height held by a nested block (a `min-height` deep in the page), a page that would fit the screen but for the room above its footer, and one that scrolls only over the foot of its footer. A last paragraph's margin is no longer a finding. `{ room }` sets the empty height allowed, or `false` for a page that fills the window by design. `ScrollState` has `mainRoom` and `footer.room` in place of `mainSlack`.

### Patch Changes

- Updated dependencies [[`b514547`](https://github.com/kith-town/kith-town/commit/b5145473295f1bd4f1dab9fb4bdbe93e4e626687)]:
  - @kithtown/worker@3.1.0

## 3.0.0

### Patch Changes

- Updated dependencies [[`d212d31`](https://github.com/kith-town/kith-town/commit/d212d31742ebbe9b258aa72dd1d4e9bcbd217885), [`8abd463`](https://github.com/kith-town/kith-town/commit/8abd4630608afb70cda31e9e973ad9c0c1ff2e62)]:
  - @kithtown/worker@3.0.0

## 2.29.0

### Minor Changes

- [#370](https://github.com/kith-town/kith-town/pull/370) [`136079c`](https://github.com/kith-town/kith-town/commit/136079c941ad864f55dbaaebeea64642c551e460) Thanks [@alxjrvs](https://github.com/alxjrvs)! - What the sites needed to come back onto the kit. `@kithtown/bot/rest`: `discordRest(token, { retries })`, a bot's own calls to Discord's REST API over `fetch` alone (each attempt timed out, a POST never sent twice after a server error), and `DiscordRestError` for a refusal. `deployCommands` now times out and tries again after a server error or a dropped connection. `@kithtown/ui`: `<st-page native>`, the page shell around a site's own header, `<main>` and footer, with its layout in `@kithtown/ui/page.css` so it needs no script; `st-page` prints as a plain block. `@kithtown/gates/biome`: the one code format every Kith Framework repo extends. New sites extend it, on Bun 1.4.5.

### Patch Changes

- Updated dependencies []:
  - @kithtown/worker@2.29.0

## 2.28.0

### Minor Changes

- [#368](https://github.com/kith-town/kith-town/pull/368) [`35c163f`](https://github.com/kith-town/kith-town/commit/35c163f70e7e27ebde95e13eccf86bb23705852c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SalvageUnion.io's tooling, now the kit's. `@kithtown/astro`: `csp: { hashInlineScripts: true }` names every inline script the pages run by hash in `_headers`' `script-src`, so a site's CSP needs no `'unsafe-inline'`; `<Head>` takes `jsonLd`, `breadcrumbs` and `speculation`, and `@kithtown/astro/head` gives `headScripts`, `jsonLdScript`, `breadcrumbList` and `speculationRules` for other renderers. `@kithtown/gates`: the `workers` gate (every Worker of one shape, Logs, Issues and source maps on), the `bundleSize` gate, `deployPreset` (a site's whole Workers Builds command table from its settings), and `bundleBudget` and `timingBudget` in `@kithtown/gates/playwright`. `@kithtown/rules`: `find --only=<words>` and `--all`, `--raw` falling back to a text's flow layer, a hyphen split across a column break rejoined, and no hits before a text's first page. `@kithtown/core`: `findSlugCollisions` names rows with `labelOf`. New sites get the strict CSP, speculation rules and a bundle budget.

### Patch Changes

- Updated dependencies [[`2791067`](https://github.com/kith-town/kith-town/commit/279106771516be4902b2941b2ab0ed02fd7d33d1)]:
  - @kithtown/worker@2.28.0

## 2.27.0

### Patch Changes

- [#347](https://github.com/kith-town/kith-town/pull/347) [`323d778`](https://github.com/kith-town/kith-town/commit/323d778b298a92b3c1a700a6fad4e8bd2282c0bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - docs: the framework is the Kith Framework; Kith.town is the site, the campaign hub at kith.town. Package descriptions, READMEs and a new site's README and AGENTS.md say so. Changelogs drop the empty entries every fixed-group release left behind.
- Updated dependencies [[`323d778`](https://github.com/kith-town/kith-town/commit/323d778b298a92b3c1a700a6fad4e8bd2282c0bb), [`323d778`](https://github.com/kith-town/kith-town/commit/323d778b298a92b3c1a700a6fad4e8bd2282c0bb)]:
  - @kithtown/worker@2.27.0

## 2.26.0

### Patch Changes

- Updated dependencies [[`2734e65`](https://github.com/kith-town/kith-town/commit/2734e652da699a2c0a1b0132078fedc26311aced), [`5386fea`](https://github.com/kith-town/kith-town/commit/5386fea1605d2e729d70aede9004e217c8ee79d1)]:
  - @kithtown/worker@2.26.0

## 2.25.0

### Patch Changes

- Updated dependencies [[`2bbab9b`](https://github.com/kith-town/kith-town/commit/2bbab9b8fe99240eb1d5f017d29d8b0d900c0b60)]:
  - @kithtown/worker@2.25.0

## 2.22.0

### Patch Changes

- Updated dependencies [[`a5f07aa`](https://github.com/kith-town/kith-town/commit/a5f07aae7f79b11aa56d4ce71562c56e78acdcf4), [`5451b53`](https://github.com/kith-town/kith-town/commit/5451b532aef5a2cc2c9aa9ecf8b586a112829a80)]:
  - @kithtown/worker@2.22.0

## 2.20.0

### Patch Changes

- Updated dependencies [[`1e06717`](https://github.com/kith-town/kith-town/commit/1e06717e85c1e2047c91c76bb183ac597d4dfafd)]:
  - @kithtown/worker@2.20.0

## 2.19.0

### Patch Changes

- Updated dependencies [[`9bda02b`](https://github.com/kith-town/kith-town/commit/9bda02b08a149152fd7a2a59a627e5664f139a2f), [`747b5de`](https://github.com/kith-town/kith-town/commit/747b5def0b0dbb73b1472ad1fcb72bf8d91590da)]:
  - @kithtown/worker@2.19.0

## 2.17.0

### Patch Changes

- Updated dependencies [[`ba11119`](https://github.com/kith-town/kith-town/commit/ba11119a36cb80e9213886fe5074fb7bc035dfb7)]:
  - @kithtown/worker@2.17.0

## 2.16.0

### Patch Changes

- Updated dependencies [[`b9f3106`](https://github.com/kith-town/kith-town/commit/b9f310676c0aebca171b3c8930f184aff8232e0f), [`335d97c`](https://github.com/kith-town/kith-town/commit/335d97c232b2f3edd1421946507cec0200dfd12c)]:
  - @kithtown/worker@2.16.0

## 2.14.0

### Minor Changes

- [#241](https://github.com/kith-town/kith-town/pull/241) [`7e22d93`](https://github.com/kith-town/kith-town/commit/7e22d9338ebff6cee1baee6ed4146bce7a184796) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Built-in `docDrift` gate: cited repo paths, bun commands, check ids, fix hints and relative markdown links are real, and agent docs keep to their size budgets. The markdown helpers are exported for a site's own doc checks.

### Patch Changes

- Updated dependencies [[`6c1fbf1`](https://github.com/kith-town/kith-town/commit/6c1fbf19c5880ba3a982e2a4401c4584c2e6997c)]:
  - @kithtown/worker@2.14.0

## 2.13.0

### Minor Changes

- [#224](https://github.com/kith-town/kith-town/pull/224) [`3041990`](https://github.com/kith-town/kith-town/commit/3041990cbab7812e229dbfe210f2a604c9fb331d) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A check can run in-process (`run`) instead of a command, and the kit ships its first built-in gates: `fileSize` and `testLayout`, each configured in `gates.config.ts` with no script of its own.

- [#228](https://github.com/kith-town/kith-town/pull/228) [`b45cf73`](https://github.com/kith-town/kith-town/commit/b45cf73e60e51ed2b7937e868125f073136dbc79) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Built-in `migrations` gate: against `origin/main`, no D1 migration is edited or deleted, a new one is numbered after them, and a drop or rename carries a `-- contract:` line.

- [#231](https://github.com/kith-town/kith-town/pull/231) [`484d622`](https://github.com/kith-town/kith-town/commit/484d6222fe25337dcc8d897b816f15883dcd9623) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Built-in `observability` gate: a site's browser error reports are started, posted, routed and let through its CSP, and its Workers have Logs, Issues and source maps on.

- [#233](https://github.com/kith-town/kith-town/pull/233) [`d8da616`](https://github.com/kith-town/kith-town/commit/d8da616c4aa38c024654e4e3c9a0a0c7ac132cb2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Built-in `workflows` gate: the CI aggregate job gates every job, one-off `bunx`/`npx` tools are pinned, and Environment secrets are read only inside their Environment. `loadWorkflowContext` and the YAML helpers are exported for a site's own invariants.

- [#246](https://github.com/kith-town/kith-town/pull/246) [`1f34981`](https://github.com/kith-town/kith-town/commit/1f34981f63a7ba4691d58a644d805f438835dbd7) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `@kithtown/gates/playwright` (`kithtown/gates/playwright`): the kit's half of a site's Playwright specs, beside the generic preset in `jrvs-works-ci/playwright`. `kitSettled(page)` waits until an Astro page is what a reader sees (eager and on-screen islands mounted, no loading skeleton, nothing `aria-busy`), for `scanPages({ settled: kitSettled })` or any spec. `needlessScroll(page)` measures the No needless scrolling rule: a page scrolls only when its content demands it, and its footer sits in the flow at the foot of a short page, never fixed or sticky.

### Patch Changes

- Updated dependencies [[`5e8af16`](https://github.com/kith-town/kith-town/commit/5e8af16bb1566bdc97b8531f6447eb263b67069b), [`03e5a7e`](https://github.com/kith-town/kith-town/commit/03e5a7e15e4ee9cb8ed3fa285a1dd41274427ce0), [`c933eec`](https://github.com/kith-town/kith-town/commit/c933eecac0587229c30977096db1849c1ec8dce3)]:
  - @kithtown/worker@2.13.0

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

## 0.15.0

### Minor Changes

- [#59](https://github.com/jrvs-works/srdtown/pull/59) [`aceabf7`](https://github.com/jrvs-works/srdtown/commit/aceabf74c402105ff6747d69707a77c2702d6644) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A `first` check can say `blocks: false`, so its failure no longer skips the other checks: every check reports in one run when the files the rest read are still in place. A failing blocking `first` check now also skips the `first` checks after it (before, they still ran against what it failed to write).

## 0.14.0

### Minor Changes

- [#57](https://github.com/jrvs-works/srdtown/pull/57) [`f8ec4e3`](https://github.com/jrvs-works/srdtown/commit/f8ec4e353c7644843d1dcc52151cde7ad6b7fb25) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `@srdtown/gates/workers-builds`: the Workers Builds script every site repeats (branch and commit, deploy and Preview refusals, Preview names and uploads, the command table as a CLI).
  
  A gates config's `prepare` step runs once before any check, whatever is selected; in GitHub Actions a passing check's output now prints in a collapsed group too.

## 0.4.0

### Patch Changes

- [#22](https://github.com/jrvs-works/srdtown/pull/22) [`964b92a`](https://github.com/jrvs-works/srdtown/commit/964b92a00a952ad73f6099a9ef420927740c6c47) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `srdtown-gates` and `srdtown-rules` stop quietly when their output is piped into a reader that closes early (`| head`), instead of crashing with EPIPE; the exit code is still the run's own.

## 0.2.0

### Minor Changes

- [#11](https://github.com/jrvs-works/srdtown/pull/11) [`cf0c154`](https://github.com/jrvs-works/srdtown/commit/cf0c15433445ca5f05261fcbb2cca35631869e13) Thanks [@alxjrvs](https://github.com/alxjrvs)! - First release of `@srdtown/gates`: one registry for every check a site runs (`defineGates`, profiles, areas, parallel runs, a pass/fail table and the `srdtown-gates` CLI), scan floors, rule sets with written exemptions, and two hygiene gates: no tracked rules text, and Discord only through `@srdtown/bot`.
