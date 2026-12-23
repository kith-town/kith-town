# @kithtown/core

## 3.13.0

No changes in this release.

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
