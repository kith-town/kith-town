# AGENTS.md

For every coding agent. Instructions only: history is in git.

## What this is

{{name}}: rules, builders and campaigns for a tabletop game, built on the Kith Framework
built on `kithtown`. Astro static output served as assets by the `{{worker}}`
Worker at https://{{domain}}. `README.md` lists what to fill in first.

## Never

- Never publish rules text the game's licence does not let you publish. Name
  the licence and its attribution in `src/pages/license.astro`, the footer
  note and `src/llms.ts`.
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
- Styling reads the kit's `--st-*` roles (`src/styles/global.css`). When the
  site needs something the kit lacks, extend the kit instead of working around it.
- Do NOT add features that were not requested; suggest them instead.

## Build & validation

```bash
bun install          # also installs the git hooks
bun run dev          # Astro dev server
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
scope (`feat(rules):`, `fix(site):`, `ci:`). Deploy runs once CI is green on main.
