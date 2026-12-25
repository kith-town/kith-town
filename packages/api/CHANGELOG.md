# @kithtown/api

## 5.5.0

### Patch Changes

- Updated dependencies [[`46d169f`](https://github.com/kith-town/kith-town/commit/46d169f97f758fa641afa67d53e1e824e16bacba), [`6e0afb4`](https://github.com/kith-town/kith-town/commit/6e0afb422de73ed47231a0f4e29abba6e82cd7f4), [`04b34de`](https://github.com/kith-town/kith-town/commit/04b34de468d5b803a60c8680a633fe75e21298c3)]:
  - @kithtown/core@5.5.0

## 5.3.0

### Patch Changes

- Updated dependencies [[`2d05048`](https://github.com/kith-town/kith-town/commit/2d0504886d8bcb35d407378a6bcc7bf6ba35e3e9)]:
  - @kithtown/core@5.3.0

## 5.2.0

### Patch Changes

- Updated dependencies [[`aa94071`](https://github.com/kith-town/kith-town/commit/aa940714e711db63057408c801e2c99f3782314b)]:
  - @kithtown/core@5.2.0

## 5.1.0

### Patch Changes

- Updated dependencies [[`529bcda`](https://github.com/kith-town/kith-town/commit/529bcda1695b68ee4e2e48590597b16109de3518)]:
  - @kithtown/core@5.1.0

## 4.1.0

### Patch Changes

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

### Patch Changes

- Updated dependencies [[`7d3f3e0`](https://github.com/kith-town/kith-town/commit/7d3f3e09f02c30d424a595f9da3baa346d9bc5d1), [`4431d00`](https://github.com/kith-town/kith-town/commit/4431d003bab5d6456e8fff62627dfbb483e4405b), [`664990e`](https://github.com/kith-town/kith-town/commit/664990e866fe5e36ae1b91b30a1873c666c0f167), [`be16a63`](https://github.com/kith-town/kith-town/commit/be16a6325f864ee3bd2f82d589fc214f4e80d7ba), [`de816f8`](https://github.com/kith-town/kith-town/commit/de816f8d2c8f453c2559933b8b2759a03bd418ee)]:
  - @kithtown/core@4.0.0

## 3.12.0

### Patch Changes

- Updated dependencies [[`82ca6ac`](https://github.com/kith-town/kith-town/commit/82ca6acdaeef04a016f856a846bc34fa3ddb33e9)]:
  - @kithtown/core@3.12.0

## 3.10.0

### Patch Changes

- Updated dependencies [[`dc3481d`](https://github.com/kith-town/kith-town/commit/dc3481d5bbbbc86d9abadc8f62849e8896f8f7a5)]:
  - @kithtown/core@3.10.0

## 3.7.0

### Patch Changes

- Updated dependencies [[`6b000ef`](https://github.com/kith-town/kith-town/commit/6b000ef54fb0b5e817a8e204edc6849f5471ea53)]:
  - @kithtown/core@3.7.0

## 3.5.0

### Patch Changes

- Updated dependencies [[`6c6e9fa`](https://github.com/kith-town/kith-town/commit/6c6e9faae1ac1667e6880380fe74c5e17e07c6b5), [`548ec55`](https://github.com/kith-town/kith-town/commit/548ec55abf05f86e2da9f57dc4e09010e2ff0d58)]:
  - @kithtown/core@3.5.0

## 3.4.0

### Patch Changes

- Updated dependencies [[`3f59a8c`](https://github.com/kith-town/kith-town/commit/3f59a8c16e0fa1cdcacd2e2d2c364becd7790f6e)]:
  - @kithtown/core@3.4.0

## 3.3.0

### Patch Changes

- Updated dependencies [[`f6998b0`](https://github.com/kith-town/kith-town/commit/f6998b0161a8eb217f8992b5ee237b7327bdc7e5), [`8f1f448`](https://github.com/kith-town/kith-town/commit/8f1f44891925d77d45c2f63420ae289ead0c74df)]:
  - @kithtown/core@3.3.0

## 3.0.0

### Patch Changes

- Updated dependencies [[`d212d31`](https://github.com/kith-town/kith-town/commit/d212d31742ebbe9b258aa72dd1d4e9bcbd217885)]:
  - @kithtown/core@3.0.0

## 2.28.0

### Patch Changes

- Updated dependencies [[`35c163f`](https://github.com/kith-town/kith-town/commit/35c163f70e7e27ebde95e13eccf86bb23705852c)]:
  - @kithtown/core@2.28.0

## 2.27.0

### Patch Changes

- [#347](https://github.com/kith-town/kith-town/pull/347) [`323d778`](https://github.com/kith-town/kith-town/commit/323d778b298a92b3c1a700a6fad4e8bd2282c0bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - docs: the framework is the Kith Framework; Kith.town is the site, the campaign hub at kith.town. Package descriptions, READMEs and a new site's README and AGENTS.md say so. Changelogs drop the empty entries every fixed-group release left behind.
- Updated dependencies [[`323d778`](https://github.com/kith-town/kith-town/commit/323d778b298a92b3c1a700a6fad4e8bd2282c0bb)]:
  - @kithtown/core@2.27.0

## 2.25.0

### Patch Changes

- Updated dependencies [[`383bd23`](https://github.com/kith-town/kith-town/commit/383bd236853f0f72fce84c0a0cd5387ac6548763)]:
  - @kithtown/core@2.25.0

## 2.24.0

### Patch Changes

- Updated dependencies [[`8d79ec1`](https://github.com/kith-town/kith-town/commit/8d79ec1ee212a57a5fd623ec68fa5f14f10efeca)]:
  - @kithtown/core@2.24.0

## 2.20.0

### Minor Changes

- [#290](https://github.com/kith-town/kith-town/pull/290) [`cd08f90`](https://github.com/kith-town/kith-town/commit/cd08f90f63d054e50bea3eb024cf6c157fded56a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `llms: { text, pages, agentUse: false }` leaves the kit's "Agent use" section out of `/llms.txt`, for a site outside the game-site family that invites agents in (RANDSUM's docs). Game sites keep the rule. `llmsTxt(doc, { agentUse: false })` is the same in `@kithtown/api`.

### Patch Changes

- Updated dependencies [[`aa225ab`](https://github.com/kith-town/kith-town/commit/aa225abf28dbe3cb4798589e9f8f0ca3ed1621f9)]:
  - @kithtown/core@2.20.0

## 2.16.0

### Patch Changes

- Updated dependencies [[`2da6fd8`](https://github.com/kith-town/kith-town/commit/2da6fd8662cdfb1245fd3486678087b02034d288)]:
  - @kithtown/core@2.16.0

## 2.14.0

### Patch Changes

- Updated dependencies [[`6c1fbf1`](https://github.com/kith-town/kith-town/commit/6c1fbf19c5880ba3a982e2a4401c4584c2e6997c)]:
  - @kithtown/core@2.14.0

## 2.13.0

### Minor Changes

- [#247](https://github.com/kith-town/kith-town/pull/247) [`27fb248`](https://github.com/kith-town/kith-town/commit/27fb248b04ec1fc00ce5c7aa5ecfe0e1138b5372) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Every `/llms.txt` the kit writes now ends with an "Agent use" section (`AGENT_USE`): a site may be read by agents but not operated by them; signing in, submitting forms and changing anything are for a person to do by hand. `llmsTxt` and `kithtown/astro`'s `llms` (hand-kept text included) always add it, last; `agentUseSection()` gives its text.

### Patch Changes

- Updated dependencies [[`fe99ce9`](https://github.com/kith-town/kith-town/commit/fe99ce924c380ec00c547954e5b8ec22561f7251)]:
  - @kithtown/core@2.13.0

## 2.9.1

### Patch Changes

- Updated dependencies [[`c053c16`](https://github.com/kith-town/kith-town/commit/c053c16694b5d002cfa8b5659e28353ae07fe1ec)]:
  - @kithtown/core@2.9.1

## 2.8.0

### Patch Changes

- Updated dependencies [[`89ff35a`](https://github.com/kith-town/kith-town/commit/89ff35ad1e50aae0dd68b084fa687550f517f8e7)]:
  - @kithtown/core@2.8.0

## 2.0.0

### Major Changes

- [#160](https://github.com/kith-town/kith-town/pull/160) [`a0d4ca3`](https://github.com/kith-town/kith-town/commit/a0d4ca36e4ec03d77d85a72307671386071927bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SRD.town is now Kith.town. Every package moves to a new name: `srdtown` is now `kithtown`, `@srdtown/*` is `@kithtown/*`, and `@srdtown/kith` (Kith's /v1 client) is `@kithtown/client`. The CLIs `srdtown-gates` and `srdtown-rules` are `kithtown-gates` and `kithtown-rules` (`kithtown gates|rules`). `<st-srdtown-stamp>` is `<st-kithtown-stamp>`, now Kith's round table and "Kith.town", linking to dev.kith.town, and the footer's `srdtown-stamp` part is `kithtown-stamp`. `/api/info.json` sends `kithtown: { compat }`; `parseApiInfo` still reads a 1.x site's `srdTown`. The old packages are deprecated with a pointer here. To move a site: swap the dependency and imports (`srdtown/ui/button` becomes `kithtown/ui/button`), the bin names, and any `st-srdtown-stamp` tag.

### Patch Changes

- Updated dependencies [[`a0d4ca3`](https://github.com/kith-town/kith-town/commit/a0d4ca36e4ec03d77d85a72307671386071927bb)]:
  - @kithtown/core@2.0.0

## 1.3.0

### Patch Changes

- [#132](https://github.com/SRD-town/srdtown/pull/132) [`47ccab2`](https://github.com/SRD-town/srdtown/commit/47ccab2543429e9ccf67118c15f8593c0202eaed) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Point the repository links at the new GitHub home, SRD-town/srdtown.
- Updated dependencies [[`47ccab2`](https://github.com/SRD-town/srdtown/commit/47ccab2543429e9ccf67118c15f8593c0202eaed)]:
  - @srdtown/core@1.3.0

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

## 0.18.0

### Minor Changes

- [#67](https://github.com/jrvs-works/srdtown/pull/67) [`8d5c127`](https://github.com/jrvs-works/srdtown/commit/8d5c12741de6a2f1aee389aa578bfb7a813f1e58) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The dataset API builds in one pass: `datasetManifestWith(input, sha256)`, and `sha256HexSync` from the new `@srdtown/api/node`. `jsonFile` takes `{ indent, newline }` so a site keeps its published bytes, and `jsonResponse` answers an endpoint with it, CORS-open.

### Patch Changes

- Updated dependencies []:
  - @srdtown/core@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`b07e0b8`](https://github.com/jrvs-works/srdtown/commit/b07e0b8fc43ce298967072a2bc01caacaa17f1bf)]:
  - @srdtown/core@0.17.0

## 0.4.0

### Patch Changes

- Updated dependencies [[`964b92a`](https://github.com/jrvs-works/srdtown/commit/964b92a00a952ad73f6099a9ef420927740c6c47)]:
  - @srdtown/core@0.4.0

## 0.2.0

### Minor Changes

- [#7](https://github.com/jrvs-works/srdtown/pull/7) [`b7d5538`](https://github.com/jrvs-works/srdtown/commit/b7d5538c475797d3634a08456c62bdd6c5bd18d6) Thanks [@alxjrvs](https://github.com/alxjrvs)! - First release of `@srdtown/api`: `GET /api/info.json` with the family's compat version (`apiInfo`, `infoResponse`, `readInfo`, `isCompatible`), the versioned dataset API's manifest and file helpers, and `llmsTxt`.

### Patch Changes

- Updated dependencies [[`e706539`](https://github.com/jrvs-works/srdtown/commit/e706539bf7f2d86b21491202d0a4f96edfa3c8ce)]:
  - @srdtown/core@0.2.0
