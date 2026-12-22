# kithtown

The Kith Framework in one install: every `@kithtown` package, as a subpath of one package on one version.

```bash
bun add kithtown
```

| Import | Is |
| --- | --- |
| `kithtown` | `@kithtown/core` |
| `kithtown/api`, `kithtown/api/node` | `@kithtown/api` |
| `kithtown/astro`, `kithtown/astro/head`, `kithtown/astro/headers`, `kithtown/astro/urlset`, `kithtown/astro/Head.astro` | `@kithtown/astro` |
| `kithtown/bot`, `kithtown/bot/credit`, `kithtown/bot/stop-sign`, `kithtown/bot/components` | `@kithtown/bot` |
| `kithtown/gates`, `kithtown/gates/workers-builds` | `@kithtown/gates` |
| `kithtown/client`, `kithtown/client/testing`, `kithtown/client/openapi.json` | `@kithtown/client` |
| `kithtown/rules`, `kithtown/rules/fidelity`, `kithtown/rules/pdf`, `kithtown/rules/web` | `@kithtown/rules` |
| `kithtown/ui/<element>`, `kithtown/ui/react/<element>`, `kithtown/ui/vue/…`, `kithtown/ui/astro/…`, `kithtown/ui/ssr`, `kithtown/ui/themes/sage.css` | `@kithtown/ui` |
| `kithtown/worker`, `kithtown/worker/auth`, `kithtown/worker/d1`, … | `@kithtown/worker` |

Each subpath re-exports its package. `kithtown` depends on each at `^` its own version, so a site that also installs one package on its own (say `@kithtown/ui`) gets one copy of it, as long as both ask for the same major version. A site that needs only one or two packages can install those instead.

Commands: `kithtown gates …` (the check runner) and `kithtown rules …` (extract and find rules text).

Astro, React, Vue, Svelte and `@lit-labs/ssr` are optional peers: install the ones your site uses. So are `turndown`, `turndown-plugin-gfm` and `node-html-parser`, for `kithtown/rules/web`, and `mupdf` (AGPL-3.0), for `kithtown/rules/pdf`.

MIT. Docs: [dev.kith.town](https://dev.kith.town).
