# @kithtown/rules

## 5.2.0

No changes in this release.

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

## 2.17.0

### Minor Changes

- [#272](https://github.com/kith-town/kith-town/pull/272) [`d9bd82c`](https://github.com/kith-town/kith-town/commit/d9bd82c85571758e3f89fdb16164a86759265c9f) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `@kithtown/rules/pdf` (`kithtown/rules/pdf`) reads a PDF SRD for its layout: `readPdf` gives each page's lines with their boxes and their runs of one font, size, weight and slant, ligatures spelled out and broken words joined; `joinLines` and `runsMarkdown` turn a paragraph's runs into Markdown with bold and italic. Its PDF engine, `mupdf`, is an optional peer, loaded only by that subpath.
  
  A web SRD's table nested in a cell now keeps its padded spans: `unspanTables` works innermost first, so rebuilding an outer row no longer drops the inner table's fix.

## 2.16.0

### Minor Changes

- [#259](https://github.com/kith-town/kith-town/pull/259) [`2da6fd8`](https://github.com/kith-town/kith-town/commit/2da6fd8662cdfb1245fd3486678087b02034d288) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A web SRD is a rules source. `GameConfig.rules` takes `{ web }` (an SRD of open web pages, checked as a URL) beside a private rules repo, with `isWebRules` to tell them apart. The new `@kithtown/rules/web` (`kithtown/rules/web`) imports one: `importWebSrd` fetches each page once into a cache and turns its text into Markdown (art left out, links between pages pointed at the site's own routes), and `writeWebExtract` writes the page-marked extract `kithtown-rules find` searches. Its HTML and Markdown libraries are optional peers, loaded only by that subpath.

## 2.5.0

### Minor Changes

- [#194](https://github.com/kith-town/kith-town/pull/194) [`78629fc`](https://github.com/kith-town/kith-town/commit/78629fca010ef13622a9b3adf42f55ffcbb0df25) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `kithtown-rules manifest [repo] [--check]` writes a private rules repo's `manifest.json` and per-book contents pages from its `manifest.config.json`, and checks them in CI: one tool for every rules repo instead of a copy in each.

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

## 0.16.0

### Minor Changes

- [#63](https://github.com/jrvs-works/srdtown/pull/63) [`60c7232`](https://github.com/jrvs-works/srdtown/commit/60c7232fd506258b797cef1a21cc50842da1f4c4) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `srdtown-rules extract --manifest` follows a rules repo's `manifest.json` (`extractRules`, `manifestTargets`, `unlistedTarget`, `extractTargets`). Each listed PDF's text goes where the entry's `text` and `raw` say (`null` or absent means none; when no PDF entry names a `raw` path, every raw layer goes beside its text in that `extracted/` folder's `raw/`). A PDF on disk the manifest doesn't list yet goes beside the listed books in its folder (a PDF with none, such as a map or a tooling fixture, is skipped), and a listed PDF that isn't pulled is skipped, both logged. It writes only those files and deletes nothing, so a transcribed errata or a web page's text stays; a `.txt` the manifest doesn't account for is named, since it is searched too. Two layers can't share a path (case-folded) or overwrite a listed file, and every PDF extracts before any text is written. A listed PDF moved elsewhere (a superseded edition) is named so its old text can be deleted. Without `--manifest`, extract works as before, but refuses a repo that has a `manifest.json` (its deletions would remove the manifest's transcripts): a site whose `rules:extract` runs on such a repo adds `--manifest`. An unknown flag is a usage error.

## 0.4.0

### Patch Changes

- [#22](https://github.com/jrvs-works/srdtown/pull/22) [`964b92a`](https://github.com/jrvs-works/srdtown/commit/964b92a00a952ad73f6099a9ef420927740c6c47) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `srdtown-gates` and `srdtown-rules` stop quietly when their output is piped into a reader that closes early (`| head`), instead of crashing with EPIPE; the exit code is still the run's own.

## 0.2.0

### Minor Changes

- [#9](https://github.com/jrvs-works/srdtown/pull/9) [`505c57a`](https://github.com/jrvs-works/srdtown/commit/505c57a408fba8f9b7a9c4641240aac33f0ac619) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Add `@srdtown/rules/fidelity`: the rules-fidelity check from SalvageUnion.io, made game-neutral. `collectProse` gathers a dataset's strings with their citations; `verifyProse` compares each with the books (tiered exact search near the cited page, then a token alignment whose differences are filed as layout artefacts, the site's named deviations, or drift); `lockFromResults` and `runLockGate` keep the lock of verdicts that CI checks without the books. Data hashes match SalvageUnion.io's lock; a site re-runs the comparison once on adoption, since the near-miss rules are stricter about numbers and page breaks.

- [#4](https://github.com/jrvs-works/srdtown/pull/4) [`2847dce`](https://github.com/jrvs-works/srdtown/commit/2847dce129a071077591f69b67dd2e0aae6f5f6c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - First release of `@srdtown/rules`: the rules extractor (`pdftotext`, flow and raw layers with page markers), the extract finder, page splitting, typographic folding, and term search that cites `Book p.N`, with the `srdtown-rules` CLI.
