# kithtown

The Kith Framework in one install: each of its parts is a subpath of this one package, on one version.

```bash
bun add kithtown
```

| Import | Is |
| --- | --- |
| `kithtown` | Citations, slugs, the game config, dataset checks |
| `kithtown/api`, `kithtown/api/node` | `/api/info.json`, the dataset API files, llms.txt |
| `kithtown/astro`, `kithtown/astro/head-tags`, `kithtown/astro/headers`, `kithtown/astro/urlset` | The Astro integration |
| `kithtown/bot`, `kithtown/bot/credit`, `kithtown/bot/stop-sign`, `kithtown/bot/components` | Discord bot plumbing |
| `kithtown/gates`, `kithtown/gates/workers-builds` | The check runner |
| `kithtown/client`, `kithtown/client/testing`, `kithtown/client/openapi.json` | Kith.town's `/v1` API, typed |
| `kithtown/rules`, `kithtown/rules/fidelity`, `kithtown/rules/pdf` | Extract, find and check rules text |
| `kithtown/ui/<element>`, `kithtown/ui/react/<element>`, `kithtown/ui/astro/…`, `kithtown/ui/ssr`, `kithtown/ui/themes/sage.css` | Web components, with React and Astro wrappers for the elements a site uses that way |
| `kithtown/worker`, `kithtown/worker/auth`, `kithtown/worker/d1`, … | The server half of a site |
| `kithtown/kith/ui/…`, `kithtown/kith/worker`, `kithtown/kith/worker/rooms`, `kithtown/kith/worker/packs`, `kithtown/kith/core` | Kith.town's own pieces |

Nothing outside `kithtown/kith/` brings Kith.town in, so a site that never imports from it never has it.

Commands: `kithtown gates …` (the check runner) and `kithtown rules …` (extract and find rules text).

Astro, React and `@lit-labs/ssr` are optional peers: install the ones your site uses. So is `mupdf` (AGPL-3.0), for `kithtown/rules/pdf`.

MIT. Docs: [dev.kith.town](https://dev.kith.town).
