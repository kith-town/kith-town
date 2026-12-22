# AGENTS.md

For every coding agent. Instructions only: history is in git.

## What this is

{{name}}: rules, builders and campaigns for a tabletop game, built on the Kith Framework
(`kithtown`), at https://{{domain}}. `README.md` lists what to fill in first.

- `apps/web`: the Astro site and its Worker (`{{worker}}`). Pages are pre-rendered;
  `src/worker/` answers the rest, with accounts in D1 (`migrations/`).
- `apps/discord-bot`: the bot, on its own Worker (`{{worker}}-discord-bot`).
- `packages/reference`: the game's data as JSON with its schemas (`game-reference`),
  which the site and the bot both read.
- `tools/workers-builds.ts`: what a deploy does.

## Never

- Never publish rules text the game's licence does not let you publish. Name
  the licence and its attribution in `packages/reference/lib/game.ts`,
  `apps/web/src/pages/license.astro`, the footer note and `apps/web/src/llms.ts`.
- Never fix or float the footer, or give a page a height of its own. The kit's
  page shell (`kithtown/ui/astro/page`) keeps the footer at the foot of a short
  page, in the flow; a page scrolls only when its content demands it.

{{#rules}}
## Find a rule

The rules text is gitignored here; the private `{{rulesRepo}}` repo is the
source. Check it out beside this one (in a cloud session, attach it as a
second repo), then `bun run rules:find <term>`: it prints `Book p.N: …` per
hit. Cite the page it prints. Never copy text from `{{rulesRepo}}` into this
repo, a PR body, an issue or a commit message unless the licence allows it.

{{/rules}}
## Critical rules

- The top sections are Reference (`/rules/`), Build (`/build/`) and Campaigns
  (`/campaigns/`), in that order.
- A campaign's page is the kit's `<st-campaign>`, and its home (the Overview
  tab) opens on the Kith.town section: `<st-campaign-card variant="member">` once
  the campaign is on kith.town, an `<st-managed-by>` line before that. All
  three are in `kithtown/kith/ui/`, the kit's opt-in Kith.town area.
- Every entry in `packages/reference/data` cites its book and page, and links
  use slugs, never ids.
- A migration on main is never edited: change the database in a new file.
- Styling reads the kit's `--st-*` roles (`apps/web/src/styles/global.css`). When the
  site needs something the kit lacks, extend the kit instead of working around it.
- Do NOT add features that were not requested; suggest them instead.

## Build & validation

```bash
bun install          # also installs the git hooks
bun run dev          # the site and its Worker, with a local D1
bun run types        # after a wrangler.jsonc change: each Worker's Env types
bun run check        # every gate (gates.config.ts); CI runs the same
bun run check --fast # pre-push
```

A new gate goes in `gates.config.ts`, never in `lefthook.yml` or a workflow.

## Before you push

Run `bun run check`, then `/code-review` in Claude Code until it passes, then
`bun review-stamp stamp pass`. CI's Review check fails any commit without a
passing stamp for its exact diff. Never stamp without the review.

## Merging

`main` needs the shared checks from [jrvs-works/ci](https://github.com/jrvs-works/ci):
Test, Audit and Review. Squash-merge only, conventional-commit titles with a
scope (`feat(web):`, `fix(reference):`, `ci:`). Deploy runs once CI is green on main.
