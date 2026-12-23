# @kithtown/astro

## 3.15.0

### Patch Changes

- Updated dependencies []:
  - @kithtown/api@3.15.0
  - @kithtown/core@3.15.0

## 3.12.0

### Patch Changes

- Updated dependencies [[`82ca6ac`](https://github.com/kith-town/kith-town/commit/82ca6acdaeef04a016f856a846bc34fa3ddb33e9)]:
  - @kithtown/core@3.12.0
  - @kithtown/api@3.12.0

## 3.10.0

### Patch Changes

- Updated dependencies [[`dc3481d`](https://github.com/kith-town/kith-town/commit/dc3481d5bbbbc86d9abadc8f62849e8896f8f7a5)]:
  - @kithtown/core@3.10.0
  - @kithtown/api@3.10.0

## 3.7.0

### Patch Changes

- Updated dependencies [[`6b000ef`](https://github.com/kith-town/kith-town/commit/6b000ef54fb0b5e817a8e204edc6849f5471ea53)]:
  - @kithtown/core@3.7.0
  - @kithtown/api@3.7.0

## 3.5.0

### Patch Changes

- Updated dependencies [[`6c6e9fa`](https://github.com/kith-town/kith-town/commit/6c6e9faae1ac1667e6880380fe74c5e17e07c6b5), [`548ec55`](https://github.com/kith-town/kith-town/commit/548ec55abf05f86e2da9f57dc4e09010e2ff0d58)]:
  - @kithtown/core@3.5.0
  - @kithtown/api@3.5.0

## 3.4.0

### Patch Changes

- Updated dependencies [[`3f59a8c`](https://github.com/kith-town/kith-town/commit/3f59a8c16e0fa1cdcacd2e2d2c364becd7790f6e)]:
  - @kithtown/core@3.4.0
  - @kithtown/api@3.4.0

## 3.3.0

### Patch Changes

- Updated dependencies [[`f6998b0`](https://github.com/kith-town/kith-town/commit/f6998b0161a8eb217f8992b5ee237b7327bdc7e5), [`8f1f448`](https://github.com/kith-town/kith-town/commit/8f1f44891925d77d45c2f63420ae289ead0c74df)]:
  - @kithtown/core@3.3.0
  - @kithtown/api@3.3.0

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
  - @kithtown/api@3.0.0

## 2.28.0

### Minor Changes

- [#368](https://github.com/kith-town/kith-town/pull/368) [`35c163f`](https://github.com/kith-town/kith-town/commit/35c163f70e7e27ebde95e13eccf86bb23705852c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SalvageUnion.io's tooling, now the kit's. `@kithtown/astro`: `csp: { hashInlineScripts: true }` names every inline script the pages run by hash in `_headers`' `script-src`, so a site's CSP needs no `'unsafe-inline'`; `<Head>` takes `jsonLd`, `breadcrumbs` and `speculation`, and `@kithtown/astro/head` gives `headScripts`, `jsonLdScript`, `breadcrumbList` and `speculationRules` for other renderers. `@kithtown/gates`: the `workers` gate (every Worker of one shape, Logs, Issues and source maps on), the `bundleSize` gate, `deployPreset` (a site's whole Workers Builds command table from its settings), and `bundleBudget` and `timingBudget` in `@kithtown/gates/playwright`. `@kithtown/rules`: `find --only=<words>` and `--all`, `--raw` falling back to a text's flow layer, a hyphen split across a column break rejoined, and no hits before a text's first page. `@kithtown/core`: `findSlugCollisions` names rows with `labelOf`. New sites get the strict CSP, speculation rules and a bundle budget.

### Patch Changes

- Updated dependencies [[`35c163f`](https://github.com/kith-town/kith-town/commit/35c163f70e7e27ebde95e13eccf86bb23705852c)]:
  - @kithtown/core@2.28.0
  - @kithtown/api@2.28.0

## 2.27.0

### Patch Changes

- [#347](https://github.com/kith-town/kith-town/pull/347) [`323d778`](https://github.com/kith-town/kith-town/commit/323d778b298a92b3c1a700a6fad4e8bd2282c0bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - docs: the framework is the Kith Framework; Kith.town is the site, the campaign hub at kith.town. Package descriptions, READMEs and a new site's README and AGENTS.md say so. Changelogs drop the empty entries every fixed-group release left behind.
- Updated dependencies [[`323d778`](https://github.com/kith-town/kith-town/commit/323d778b298a92b3c1a700a6fad4e8bd2282c0bb)]:
  - @kithtown/core@2.27.0
  - @kithtown/api@2.27.0

## 2.25.0

### Patch Changes

- Updated dependencies [[`383bd23`](https://github.com/kith-town/kith-town/commit/383bd236853f0f72fce84c0a0cd5387ac6548763)]:
  - @kithtown/core@2.25.0
  - @kithtown/api@2.25.0

## 2.24.0

### Patch Changes

- Updated dependencies [[`8d79ec1`](https://github.com/kith-town/kith-town/commit/8d79ec1ee212a57a5fd623ec68fa5f14f10efeca)]:
  - @kithtown/core@2.24.0
  - @kithtown/api@2.24.0

## 2.21.1

### Patch Changes

- [#301](https://github.com/kith-town/kith-town/pull/301) [`28f6792`](https://github.com/kith-town/kith-town/commit/28f679245e1970d3da03f39eae612c246e04da1b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `pageShots` draws a preview that never got ready once more on a newly loaded page (`retries`, default 1), so a page that failed to start on a busy build machine no longer fails the build. Closing the build's preview server no longer warns when it has already stopped.
- Updated dependencies []:
  - @kithtown/api@2.21.1
  - @kithtown/core@2.21.1

## 2.20.0

### Minor Changes

- [#290](https://github.com/kith-town/kith-town/pull/290) [`cd08f90`](https://github.com/kith-town/kith-town/commit/cd08f90f63d054e50bea3eb024cf6c157fded56a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `llms: { text, pages, agentUse: false }` leaves the kit's "Agent use" section out of `/llms.txt`, for a site outside the game-site family that invites agents in (RANDSUM's docs). Game sites keep the rule. `llmsTxt(doc, { agentUse: false })` is the same in `@kithtown/api`.

### Patch Changes

- Updated dependencies [[`aa225ab`](https://github.com/kith-town/kith-town/commit/aa225abf28dbe3cb4798589e9f8f0ca3ed1621f9), [`cd08f90`](https://github.com/kith-town/kith-town/commit/cd08f90f63d054e50bea3eb024cf6c157fded56a)]:
  - @kithtown/core@2.20.0
  - @kithtown/api@2.20.0

## 2.16.0

### Minor Changes

- [#265](https://github.com/kith-town/kith-town/pull/265) [`335d97c`](https://github.com/kith-town/kith-town/commit/335d97c232b2f3edd1421946507cec0200dfd12c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Two new entries. `@kithtown/worker/usage` (and `/usage/browser`) counts which parts of a site get used, with no cookie, address, account, query or hash: page views and named events as Workers Analytics Engine points, ids taken out of each route, nothing sent when the browser asks not to be tracked. `@kithtown/astro/changelog` reads a site's changelog from `main`'s history at build time (`readChangelog`, `changelogFromLog`, by the day each change reached main) and writes its Atom feed (`changelogFeed`).

### Patch Changes

- Updated dependencies [[`2da6fd8`](https://github.com/kith-town/kith-town/commit/2da6fd8662cdfb1245fd3486678087b02034d288)]:
  - @kithtown/core@2.16.0
  - @kithtown/api@2.16.0

## 2.14.0

### Patch Changes

- Updated dependencies [[`6c1fbf1`](https://github.com/kith-town/kith-town/commit/6c1fbf19c5880ba3a982e2a4401c4584c2e6997c)]:
  - @kithtown/core@2.14.0
  - @kithtown/api@2.14.0

## 2.13.0

### Minor Changes

- [#247](https://github.com/kith-town/kith-town/pull/247) [`27fb248`](https://github.com/kith-town/kith-town/commit/27fb248b04ec1fc00ce5c7aa5ecfe0e1138b5372) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Every `/llms.txt` the kit writes now ends with an "Agent use" section (`AGENT_USE`): a site may be read by agents but not operated by them; signing in, submitting forms and changing anything are for a person to do by hand. `llmsTxt` and `kithtown/astro`'s `llms` (hand-kept text included) always add it, last; `agentUseSection()` gives its text.

- [#251](https://github.com/kith-town/kith-town/pull/251) [`05c05d9`](https://github.com/kith-town/kith-town/commit/05c05d9e3579fcc37d822da8224a87c19da57142) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `pageShots` in `@kithtown/astro/og` draws previews by photographing the site's own pages at build, for a look Satori can't draw. A `previews` renderer that sets `pages: true` gets the build served on a local port while it draws (`render(preview, { url })`, the site's root with its base; the dev server's in dev), and `close()` once every preview is drawn. `serveDir` is exported for builds that aren't Astro's.

- [#220](https://github.com/kith-town/kith-town/pull/220) [`9225bfd`](https://github.com/kith-town/kith-town/commit/9225bfdedddeca910d29be2a9d525a9997b026b1) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `@kithtown/astro/og` draws a site's link preview images ahead, at build: `linkPreviews({ list, template })` hands the integration every image, drawn with Satori and resvg in Node from the site's own template (`h`, `img`, `dataUri`, `packageFile`, `tint`). `satori` and `@resvg/resvg-js` are optional peers.

### Patch Changes

- Updated dependencies [[`27fb248`](https://github.com/kith-town/kith-town/commit/27fb248b04ec1fc00ce5c7aa5ecfe0e1138b5372), [`fe99ce9`](https://github.com/kith-town/kith-town/commit/fe99ce924c380ec00c547954e5b8ec22561f7251)]:
  - @kithtown/api@2.13.0
  - @kithtown/core@2.13.0

## 2.11.0

### Minor Changes

- [#216](https://github.com/kith-town/kith-town/pull/216) [`2bb37e1`](https://github.com/kith-town/kith-town/commit/2bb37e120306678b23365506f950efb02fec669e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The service worker takes `config.appShell`: one page in `shell` that boots every app in `apps`. An app's addresses then come from the network with no time limit and, offline, get this build's copy of that page, never a copy kept from a visit.

- [#215](https://github.com/kith-town/kith-town/pull/215) [`4e25668`](https://github.com/kith-town/kith-town/commit/4e256681de42f2f657b3ed1d6262cefc4d671f0d) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The service worker takes `config.assets`, the folder a build puts its hashed files in (default `/_astro/`), for sites that set Astro's `build.assets`; `precacheFiles(dir, { assets })` reads the same folder. Install now also follows references into its subfolders, and `precacheFiles` throws when a folder passed as `assets` is not in the build at all, rather than listing nothing.

### Patch Changes

- Updated dependencies []:
  - @kithtown/api@2.11.0
  - @kithtown/core@2.11.0

## 2.10.0

### Minor Changes

- [#213](https://github.com/kith-town/kith-town/pull/213) [`928f0fc`](https://github.com/kith-town/kith-town/commit/928f0fc94577bbd3e43620f9c06ba8daad4f46d7) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The service worker (`@kithtown/astro/sw`) can precache a build's every hashed file (`config.precache`, listed by the new `precacheFiles(dir)`), failing the install if one is missing, and can hold a new build's worker while a tab is open in one of the site's apps (`config.holdWhile`) until a page posts `{ type: 'skip-waiting' }`.

### Patch Changes

- Updated dependencies []:
  - @kithtown/api@2.10.0
  - @kithtown/core@2.10.0

## 2.9.1

### Patch Changes

- Updated dependencies [[`c053c16`](https://github.com/kith-town/kith-town/commit/c053c16694b5d002cfa8b5659e28353ae07fe1ec)]:
  - @kithtown/core@2.9.1
  - @kithtown/api@2.9.1

## 2.8.0

### Patch Changes

- Updated dependencies [[`89ff35a`](https://github.com/kith-town/kith-town/commit/89ff35ad1e50aae0dd68b084fa687550f517f8e7)]:
  - @kithtown/core@2.8.0
  - @kithtown/api@2.8.0

## 2.7.0

### Minor Changes

- [#201](https://github.com/kith-town/kith-town/pull/201) [`bfc54e0`](https://github.com/kith-town/kith-town/commit/bfc54e000c34ef2665a800a144d12208338e43d4) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `@kithtown/astro/sw`: a site's offline service worker (Duality Town's, made general). `serviceWorkerSource({ site, config, strategyFor })` writes `/sw.js`: pages network-first with the last-seen copy offline, hashed files cache-first, data refreshed behind the cache, every cache named for the site's `prefix`.

### Patch Changes

- Updated dependencies []:
  - @kithtown/api@2.7.0
  - @kithtown/core@2.7.0

## 2.6.0

### Minor Changes

- [#198](https://github.com/kith-town/kith-town/pull/198) [`3a8da57`](https://github.com/kith-town/kith-town/commit/3a8da57a6c99adad5ad9984d345c318c459b21a0) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `@kithtown/bot/components`: Discord's Components V2 as plain data (`toComponentsV2`) and a page's Component Embed (`componentEmbedJson`, `fitsComponentEmbed`, `COMPONENT_EMBED_MAX_BYTES`, `escapeJsonForScript`), loading no Discord library. `componentEmbedScript(json)` in `@kithtown/astro/head` (and `<Head componentEmbed>`) writes it in `<script id="discord:component-embed">`.

### Patch Changes

- Updated dependencies []:
  - @kithtown/api@2.6.0
  - @kithtown/core@2.6.0

## 2.1.0

### Minor Changes

- [#165](https://github.com/kith-town/kith-town/pull/165) [`fa282f7`](https://github.com/kith-town/kith-town/commit/fa282f71bdc0d8e6919c8cc09a7bafb6d9e961ec) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Baseline response headers and the 404 page for every site. `kithtown({ headers: true })` puts the family's baseline (HSTS, nosniff, frame DENY, referrer and permissions policies) in front of the site's own `_headers`, whose CSP stays its own; `withBaseline` from `@kithtown/astro/headers` does the same for a build that isn't Astro's. `refuse: { notFound: true }` refuses a build with no `404.html`, and `@kithtown/worker`'s `notFoundPage` answers a Worker's miss with that page, a 404 status and no cache.

### Patch Changes

- Updated dependencies []:
  - @kithtown/api@2.1.0
  - @kithtown/core@2.1.0

## 2.0.0

### Major Changes

- [#160](https://github.com/kith-town/kith-town/pull/160) [`a0d4ca3`](https://github.com/kith-town/kith-town/commit/a0d4ca36e4ec03d77d85a72307671386071927bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SRD.town is now Kith.town. Every package moves to a new name: `srdtown` is now `kithtown`, `@srdtown/*` is `@kithtown/*`, and `@srdtown/kith` (Kith's /v1 client) is `@kithtown/client`. The CLIs `srdtown-gates` and `srdtown-rules` are `kithtown-gates` and `kithtown-rules` (`kithtown gates|rules`). `<st-srdtown-stamp>` is `<st-kithtown-stamp>`, now Kith's round table and "Kith.town", linking to dev.kith.town, and the footer's `srdtown-stamp` part is `kithtown-stamp`. `/api/info.json` sends `kithtown: { compat }`; `parseApiInfo` still reads a 1.x site's `srdTown`. The old packages are deprecated with a pointer here. To move a site: swap the dependency and imports (`srdtown/ui/button` becomes `kithtown/ui/button`), the bin names, and any `st-srdtown-stamp` tag.

### Patch Changes

- Updated dependencies [[`a0d4ca3`](https://github.com/kith-town/kith-town/commit/a0d4ca36e4ec03d77d85a72307671386071927bb)]:
  - @kithtown/api@2.0.0
  - @kithtown/core@2.0.0

## 1.3.0

### Patch Changes

- [#132](https://github.com/SRD-town/srdtown/pull/132) [`47ccab2`](https://github.com/SRD-town/srdtown/commit/47ccab2543429e9ccf67118c15f8593c0202eaed) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Point the repository links at the new GitHub home, SRD-town/srdtown.
- Updated dependencies [[`47ccab2`](https://github.com/SRD-town/srdtown/commit/47ccab2543429e9ccf67118c15f8593c0202eaed)]:
  - @srdtown/api@1.3.0
  - @srdtown/core@1.3.0

## 1.1.0

### Patch Changes

- [#125](https://github.com/jrvs-works/srdtown/pull/125) [`69c7013`](https://github.com/jrvs-works/srdtown/commit/69c701371d568a1350548a0dc5f4598f18acade2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The kit's name in the READMEs is now SRD.town. Package names stay `@srdtown/*`.

- [#127](https://github.com/jrvs-works/srdtown/pull/127) [`0f7192d`](https://github.com/jrvs-works/srdtown/commit/0f7192dd4a8bd0dd64b7756266fb24aff777aa17) Thanks [@alxjrvs](https://github.com/alxjrvs)! - New package `srdtown`: the whole framework in one install, every `@srdtown` package as a subpath (`srdtown/ui/button`, `srdtown/worker/auth`; `srdtown` itself is `@srdtown/core`), with the `srdtown` command (`srdtown gates`, `srdtown rules`). `@srdtown/astro`'s `astro` peer is now optional, so a site without Astro that installs `srdtown` is not given Astro.
- Updated dependencies [[`69c7013`](https://github.com/jrvs-works/srdtown/commit/69c701371d568a1350548a0dc5f4598f18acade2)]:
  - @srdtown/api@1.1.0
  - @srdtown/core@1.1.0

## 1.0.0

### Major Changes

- [#111](https://github.com/jrvs-works/srdtown/pull/111) [`0a96b77`](https://github.com/jrvs-works/srdtown/commit/0a96b77fdfa185fc998b4e854b66130f9eb2190b) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SrdTown 1.0. The Stage 1 exit check passed: SalvageUnion.io and Duality Town run on the kit with builds identical to before it. From 1.0 on, the packages follow semver, so a breaking change needs a major version and sites can take minor and patch updates automatically. No code changes in this release.

### Patch Changes

- Updated dependencies [[`0a96b77`](https://github.com/jrvs-works/srdtown/commit/0a96b77fdfa185fc998b4e854b66130f9eb2190b)]:
  - @srdtown/api@1.0.0
  - @srdtown/core@1.0.0

## 0.20.0

### Minor Changes

- [#71](https://github.com/jrvs-works/srdtown/pull/71) [`1e5499b`](https://github.com/jrvs-works/srdtown/commit/1e5499b45b75db62ac4ee3199c9fa7f8373e8a52) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `llms` also takes a hand-kept file's text, and `{ text, pages }` lists every URL the sitemap lists after it. `replaces: ['/llms.txt']` writes the integration's file again after every other integration has run, over one another writes (starlight-page-actions), never over a page or a `public/` file; without it, a clash is refused whichever writes first. `refuse.ignore` skips pages built for another host. `sitemapUrls(dir)` reads a built sitemap's URLs.

### Patch Changes

- Updated dependencies []:
  - @srdtown/api@0.20.0
  - @srdtown/core@0.20.0

## 0.19.0

### Minor Changes

- [#69](https://github.com/jrvs-works/srdtown/pull/69) [`09e0f08`](https://github.com/jrvs-works/srdtown/commit/09e0f0801aa2034ee8539a8adc7fe5b2a694cc50) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Build refusals read a `_redirects` file in the build as redirects (3xx rules only), and `refuse.deadLinks.onDemand` lets a site say which paths its server answers, for a catch-all miss route or an app shell checked against its route tree (`linkFacts` applies it for a site's own gates). `SiteFacts.onDemand` now takes any `{ test(path) }` matcher, and `SiteFacts.served` holds paths no site answer replaces. `game` may be only `{ name, site }` when `info: false`. `@srdtown/astro/urlset` writes a urlset for pages a server answers.

### Patch Changes

- Updated dependencies []:
  - @srdtown/api@0.19.0
  - @srdtown/core@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies [[`8d5c127`](https://github.com/jrvs-works/srdtown/commit/8d5c12741de6a2f1aee389aa578bfb7a813f1e58)]:
  - @srdtown/api@0.18.0
  - @srdtown/core@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`b07e0b8`](https://github.com/jrvs-works/srdtown/commit/b07e0b8fc43ce298967072a2bc01caacaa17f1bf)]:
  - @srdtown/core@0.17.0
  - @srdtown/api@0.17.0

## 0.4.0

### Minor Changes

- [#23](https://github.com/jrvs-works/srdtown/pull/23) [`367a7e1`](https://github.com/jrvs-works/srdtown/commit/367a7e1ba220a7953bc36c629aa44ea63732b0bd) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Add `@srdtown/astro`, the Astro integration for SRD sites: `srdtown({ game })` serves `/api/info.json`, `llms.txt` and the site's own files (its dataset API), draws link previews, writes the sitemap, checks and sets redirects, and refuses a broken build (no styled home page, dead same-site links, UUID links, pages without a title). `@srdtown/astro/Head.astro` and `@srdtown/astro/head` write a page's head tags.

### Patch Changes

- Updated dependencies [[`964b92a`](https://github.com/jrvs-works/srdtown/commit/964b92a00a952ad73f6099a9ef420927740c6c47)]:
  - @srdtown/core@0.4.0
  - @srdtown/api@0.4.0
