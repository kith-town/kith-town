# kithtown/api

An SRD site's public API, as file bodies and answers its framework serves. No game text lives here.

- `GET /api/info.json`: `apiInfo` (built from the site's `GameConfig`), served at `INFO_PATH`. `kithtown.compat` is the family's contract version: additive is minor, a removal is major, so Kith.town, Vellum and jrvs.works can refuse a mismatch instead of failing silently.
- The dataset API (`/api/v<N>/`): `datasetPath`, `datasetUrls` (root-relative for a `site` of `''`), `datasetManifestWith(input, sha256HexSync)` (every collection with its item count, URLs and a SHA-256 of its data), with `sha256HexSync` from `kithtown/api/node` (build time only, never a Worker), `withSchemaId` (points a generated schema's `$id` at its URL and changes nothing else), and `jsonFile` and `jsonResponse`, which take `{ indent, newline }` so a site's published bytes do not move when it adopts them.
- `llmsTxt`: `/llms.txt` in the llmstxt.org shape. Every file ends with the family's rule: a site may be read by agents, never operated by them (no sign-in, forms or changes; a person does those by hand). A game site cannot drop or reword it (only a site outside the family that invites agents in, RANDSUM's docs, leaves it out, through `kithtown/astro`'s `agentUse: false`); `agentUseSection()` is its text, and `withoutAgentUse(text)` takes a hand-kept file's own "Agent use" section out (kithtown/astro does both for a hand-kept `llms`).
- `robotsTxt({ sitemap, closed })`: `/robots.txt` with the family's rule: search engines may read a site, crawlers that gather text to train AI models may not, and the `closed` paths (sign-in, say) are closed to every crawler.

```ts
import { apiInfo, INFO_PATH, jsonFile } from 'kithtown/api'

const info = apiInfo({ site: 'https://lantern.example', name: 'Lantern', game, api: { version: 1, path: '/api/v1' } })
files.push([INFO_PATH, jsonFile(info)])
```

The site's hosted connector endpoint (`/mcp`) will live here too.

MIT. Part of [the Kith Framework](https://dev.kith.town).
