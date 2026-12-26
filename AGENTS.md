# AGENTS.md

For every coding agent. Instructions only: history is in git.

## What this is

Names: **The Kith Framework** is this kit (the `@kithtown/*` packages, `kithtown`, dev.kith.town); **Kith.town** is the site, the campaign hub at kith.town (`apps/kith`). Never call the framework Kith.town in anything a person reads.

A Bun workspace that publishes the Kith Framework (the kit) as one npm package, `kithtown` (`packages/kithtown`), with `create-kithtown` beside it on the same version (changesets `fixed` group). The other folders in `packages/` are the parts it is built from: private `@kithtown/*` packages, each copied into it and exported as a subpath. Its exports are generated: after changing a part's exports or dependencies, run `bun --filter kithtown exports`.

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
bun run check --fast # the gates that need no build
bun run check build typecheck  # just those gates by id (--list names them, with their fixes)
bun --filter <package> test  # one package's tests, once `bun run build` has run
bun run check        # every gate, browser specs included: CI's job, not a local step
bun run changeset  # every change under packages/ needs one, naming `kithtown`
```

A new gate goes in `gates.config.ts`, which `check` and CI both read, never in a workflow.

## Conventions

- Bun only. Biome formats and lints (no semicolons, single quotes, no trailing commas).
- Strict TypeScript with `isolatedDeclarations` and `exactOptionalPropertyTypes`: explicit return types on exports.
- ESM only: `dist/<entry>.js` plus `.d.ts`, built by bunup.
- Tests: `bun:test` in each package's `__tests__/`.
- A new game site starts from `packages/create-kithtown` (`bun create kithtown <domain>`); its `template/` is what every new site gets, so a family-wide rule (top sections, footer, gates) changes there too. In it, a leading `_` becomes `.` and `.tmpl` is dropped.
- A new kit piece (a subpath or a UI element) lands with its first use in a site: in the same PR for an app here, in the site's next PR for one in another repo. `bun scripts/kit-usage.ts` lists the pieces no site uses; a weekly run keeps them in one `kit-usage` issue.
- Every UI element has a specimen of each of its states in `packages/ui/e2e/specimens/`, which the `ui-e2e` gate scans with axe; a new element without one fails it.
- A new package: copy `packages/core`'s `package.json`, `tsconfig.json`, `bunup.config.ts`, then add it to the README table. It stays `private`: npm gets it inside `kithtown`.

## Before you push

1. Run `bun run check --fast` (there is no push hook) and the tests your change touches. CI runs the whole suite and the browser specs, so don't run those here except one spec you are fixing.
2. Once, when the change is finished: `/code-review low` for a small change, `/code-review medium` for the rest, never higher unless Jrvs asks. Fix what it finds.
3. `bun review-stamp stamp pass`. CI's Review check fails any commit without a passing stamp for its exact diff, so a later edit needs a new review and stamp. Never stamp without the review. The stamp refuses merge commits: rebase onto `main`, never merge it in.

## Merging

One pull request per ask, related changes together, never a stack unless Jrvs asks for one. Open it ready for review, not as a draft, turn on auto-merge (squash) and stop: come back only for a failed check or a conflict. Leave auto-merge off only when Jrvs says to hold it or a finding is unfixed.

Conventional-commit titles with a scope (`feat(core):`, `ci:`). A `kith` change that players notice also carries `Release note: What it means to them, in plain sentences.` in its commit message (or `Release note (improved|fixed):`): What's new shows only those. Releases are batched: the Release workflow opens or refreshes the `chore: version packages` PR once a day (or when run by hand for an urgent fix), and merging it publishes. `main` needs the shared checks from [alxjrvs/ci](https://github.com/alxjrvs/ci): Test, Audit and Review.

Production, for all three sites: follow [`docs/RELEASING.md`](docs/RELEASING.md) (`scripts/release.sh`).
