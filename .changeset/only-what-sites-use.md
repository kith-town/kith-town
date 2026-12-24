---
'@kithtown/api': major
'@kithtown/astro': major
'@kithtown/bot': major
'@kithtown/client': major
'@kithtown/core': major
'@kithtown/gates': major
'@kithtown/rules': major
'@kithtown/ui': major
'@kithtown/worker': major
'kithtown': major
---

The kit exports only what a site uses. A site that typechecks on this version needs no other change. Gone, because no site imported them:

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
