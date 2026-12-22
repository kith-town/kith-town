# The Kith Framework

The Kith Framework is the TypeScript framework for putting a tabletop game's rules on the web: cited pages, data checks, a Cloudflare Workers server, a Discord bot and themeable web components. One install, `bun add kithtown`, brings all of it; each piece is also its own `@kithtown/*` package. Showcase and docs: [dev.kith.town](https://dev.kith.town). [Kith.town](https://kith.town) is something else: the campaign hub built on it.

The Kith Framework holds code only: never game text, art or rules. Each site brings its own game config, schemas, pages and theme; the framework brings the rest.

## Built on the Kith Framework

| Site | What it is | Runs on |
| --- | --- | --- |
| [SalvageUnion.io](https://salvageunion.io) | The Salvage Union SRD as cited pages, a JSON API, a character builder and game manager, and a Discord bot | `kithtown`: ui, astro, worker, api, bot, core, rules, gates |
| [Duality.town](https://duality.town) | A searchable, linkable reference for the Daggerheart SRD | `kithtown`: ui, astro, worker, api, bot, core, rules, gates |
| [Kith.town](https://kith.town) | Campaigns and game days for a group, shown in Discord ([`apps/kith`](apps/kith), here); its API ships as `@kithtown/client` | `@kithtown/ui` |
| [RANDSUM](https://randsum.dev) | Dice notation and rollers; `@randsum/ui` extends `@kithtown/ui` | `@kithtown/ui` |

<!-- Links to Vellum are hidden for now (Jrvs, 16 Dec 2026). To show it again, put this row back above RANDSUM's:
| [Vellum](https://vellumhud.com) | A character HUD for the table | `@kithtown/ui` |
-->

`@kithtown/ui`'s footer carries the Kith.town (linking to kith.town) and JRVS.works stamps; a site that rolls dice (SalvageUnion.io, Duality.town, dev.kith.town) adds Rolls by RANDSUM from `@randsum/ui` before them.

## Packages

| Package | What it is | Status |
| --- | --- | --- |
| [`kithtown`](packages/kithtown) | The whole framework in one install: every package below as a subpath (`kithtown/ui/button`), plus the `kithtown` command | new |
| [`create-kithtown`](packages/create-kithtown) | `bun create kithtown moves.town`: a new game site on `kithtown`, with Reference, Build and Campaigns, the page shell and footer stamps, headers and llms.txt | new |
| [`@kithtown/core`](packages/core) | Source citations, slugs, the game config contract, the game registry, dataset checks, editions and errata, search ranking | 0.1 |
| [`@kithtown/bot`](packages/bot) | Discord bot plumbing on `@randsum/discord`: component ids, the /bot page's command list and sample replies, dice, term lookup | new |
| [`@kithtown/rules`](packages/rules) | The private rules text: extract it, find a rule with its page, and check a site's data against it | new |
| [`@kithtown/gates`](packages/gates) | The check runner: one registry for `check`, pre-push and CI, scan floors, rule sets, and the kit's hygiene gates | new |
| [`@kithtown/api`](packages/api) | `/api/info.json` and the compat contract, the dataset API files, llms.txt | new |
| [`@kithtown/worker`](packages/worker) | The server half of a site: Discord sign-in, D1 helpers and a test harness, backups and share links, live tables, error reporting | new |
| [`@kithtown/astro`](packages/astro) | The Astro integration: `/api/info.json`, llms.txt and dataset files, link previews, the sitemap, redirects, build refusals and page heads | new |
| [`@kithtown/client`](packages/client) | Kith's `/v1` API for other products: its OpenAPI file, the type of every answer, and a typed client | new |
| [`@kithtown/ui`](packages/ui) | The shared UI as Lit web components with React, Vue and Astro wrappers and Svelte types, themed per site through `--st-*` roles; the Sage theme | new |

`@kithtown/client` grows in Stage 2 into the whole Kith table integration (the gateway and managed tables).

Every package shares one version, so a site never mixes them. A site that uses most of the framework installs `kithtown`; one that needs a single piece installs that package.

## The agent plugin

[`plugins/kithtown`](plugins/kithtown) is the Claude Code plugin every JRVS.works repo enables: shared subagents (rules lookup, gate fixer, design reviewer), skills (open a PR, stack PRs, site operations) and hooks (install on session start, guard generated files, typecheck after an edit). It ships from this repo's marketplace, not npm: `/plugin install kithtown --marketplace kith-town/kith-town`, or the two settings keys in its README.

## dev.kith.town

[`apps/site`](apps/site) is dev.kith.town, built on the framework itself: one Astro page whose every element is `@kithtown/ui` in the Sage theme, with the sites built on the Kith Framework, every package (its README opens in place) and a live gallery of the UI. It is private and never published to npm. `bun run site:dev` serves it; `bun run check` builds it; a green CI on main deploys it to dev.kith.town (`.github/workflows/deploy-site.yml`).

[`apps/kith`](apps/kith) is Kith, the campaign hub at kith.town: a Cloudflare Worker with its site (`web/`) and its CMS (`cms/`). It is private to this repo, never published. `bun run kith:dev` serves it; `bun run kith:check` checks it; a green CI on main deploys it to staging.kith.town when anything since its last deploy there touches it, and running that workflow by hand sends what staging runs to kith.town (`.github/workflows/deploy-kith.yml`).

## Develop

```bash
bun install
bun run check      # every gate in gates.config.ts: Biome, build, typecheck, tests, dev.kith.town, Kith
bun run changeset  # describe a change to a published package
```

Releases are automatic: merging a changeset opens a version PR, and merging that publishes to npm through trusted publishing.

## Licence

MIT. See [LICENSE](LICENSE).
