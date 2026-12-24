# AGENTS.md

For every coding agent. Instructions only: history is in git.

## What this is

Names: **The Kith Framework** is this kit (the `@kithtown/*` packages, `kithtown`, dev.kith.town); **Kith.town** is the site, the campaign hub at kith.town (`apps/kith`). Never call the framework Kith.town in anything a person reads.

A Bun workspace that publishes the Kith Framework (the kit) as `@kithtown/*` npm packages, one per folder in `packages/`, all on one version (changesets `fixed` group), plus `kithtown` (`packages/kithtown`), the framework package that re-exports every one of them as a subpath. Its exports are generated: after changing a package's exports, run `bun --filter kithtown exports`.

It also holds the apps built on the kit here: dev.kith.town (`apps/site`, its showcase) and Kith (`apps/kith`, the campaign hub at kith.town, with its own Worker, D1, domain and deploy). Kith's rules are in `apps/kith/AGENTS.md`; it is not published and keeps vitest; Biome covers it like the rest. Packages never import an app.

## Never

- Never add game text, art, rules or any content from a private rules repo (`su-rules`, `dh-rules`). This repo is public; tests use invented games only.
- Never run `npm publish` or `bun publish`. Publishing goes only through `scripts/publish.ts` in the Release workflow.
- Never import another package's `src/` or `dist/`; import its published entry (`@kithtown/core`). Biome enforces this.
- RANDSUM stands alone: the Kith Framework uses `@randsum/*`, never the other way round, and no published RANDSUM package names a Kith Framework package. Dice parts (the roller, the Rolls by RANDSUM stamp) live in `@randsum/ui`; sites reach Discord through `@kithtown/bot`, never `@randsum/discord` directly.
- The kit never needs Kith the product: a game site built on `kithtown` works with no Kith account, and nothing in `packages/` calls kith.town unless the site opts in. What is Kith.town's own (campaign, table and sign-in elements, rooms, packs, account words) lives in a package's `src/kith/`, exported under `./kith` and as `kithtown/kith/<package>/…`; nothing outside it imports from it, except types.

## The agent plugin

`plugins/kithtown` is a Claude Code plugin, not a package: no changeset, and every change under it bumps its `plugin.json` version. `plugins/AGENTS.md` has the rules.

## Layout

- No needless scrolling (Jrvs): on every site a page scrolls only when its content demands it. A short page fits one screen with the footer at its foot, in the flow, never fixed. `<st-page>` is that shell (a screen-tall column whose main takes the spare height); a site that lays out its own page does the same.

## Build & validation

```bash
bun install
bun run check        # every gate in gates.config.ts: build, biome ci, typecheck, tests, plugin, site, publish dry run, Kith
bun run check --fast # biome and the plugin tests, no build
bun run check build kith  # just those gates by id (--list names them, with their fixes)
bun run changeset  # every change to a published package needs one
```

A new gate goes in `gates.config.ts`, which `check` and CI both read, never in a workflow.

## Conventions

- Bun only. Biome formats and lints (no semicolons, single quotes, no trailing commas).
- Strict TypeScript with `isolatedDeclarations` and `exactOptionalPropertyTypes`: explicit return types on exports.
- ESM only: `dist/<entry>.js` plus `.d.ts`, built by bunup.
- Tests: `bun:test` in each package's `__tests__/`.
- A new game site starts from `packages/create-kithtown` (`bun create kithtown <domain>`); its `template/` is what every new site gets, so a family-wide rule (top sections, footer, gates) changes there too. In it, a leading `_` becomes `.` and `.tmpl` is dropped.
- A new kit piece (a subpath or a UI element) lands with its first use in a site, in the same stack of PRs. `bun scripts/kit-usage.ts` lists the pieces no site uses; a weekly run keeps them in one `kit-usage` issue.
- Every UI element has a specimen of each of its states in `packages/ui/e2e/specimens/`, which the `ui-e2e` gate scans with axe; a new element without one fails it.
- A new package: copy `packages/core`'s `package.json`, `tsconfig.json`, `bunup.config.ts`, then add it to the README table.

## Before you push

Run `bun run check` (Kith included), then `/code-review` in Claude Code until it passes, then `bun review-stamp stamp pass`. CI's Review check fails any commit without a passing stamp for its exact diff. Never stamp without the review.

## Merging

Squash-merge only, conventional-commit titles with a scope (`feat(core):`, `ci:`). Releases are batched: the Release workflow opens or refreshes the `chore: version packages` PR once a day (or when run by hand for an urgent fix), and merging it publishes. `main` needs the shared checks from [alxjrvs/ci](https://github.com/alxjrvs/ci): Test, Audit and Review.

Production, for all three sites: follow [`docs/RELEASING.md`](docs/RELEASING.md) (`scripts/release.sh`).
