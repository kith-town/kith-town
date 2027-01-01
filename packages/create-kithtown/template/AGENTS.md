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
- `tools/workers-builds.ts`: what a deploy does. Each Worker's `cloudflare.config.ts` has three
  targets: production, staging and this computer.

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

- The top sections are Reference (`/rules/`), Builder (`/build/`) and Campaigns
  (`/campaigns/`), in that order.
- A campaign's page is the kit's `<st-campaign>`, and its last tab, Kith.town, is
  the Kith.town section: `<st-campaign-card variant="member">` once the campaign
  is on kith.town, an `<st-managed-by>` line before that. It follows the page's
  light or dark mode through `color-scheme`. All
  three are in `kithtown/kith/ui/`, the kit's opt-in Kith.town area.
{{#kith}}
- A campaign's name, GM, players and invite are Kith.town's, and change there first: only through
  `kithOf(env)` (`apps/web/src/worker/kith.ts`), never by writing the tables from a route.
  `CampaignSite` there is the site's own half; the rest is the kit's (`kithCampaigns`).
- The site's name on Kith.town (`SITE_ID` in `apps/web/src/lib/kith.ts`) never changes.
{{/kith}}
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
bun run check --fast # every gate but the build (pre-push runs it)
bun run check        # every gate (gates.config.ts): CI's job, not a local step
```

A new gate goes in `gates.config.ts`, never in `lefthook.yml` or a workflow.

## Before you push

1. Run the tests your change touches. The push itself runs `bun run check --fast`.
2. Once, when the change is finished: `/code-review low` for a small change,
   `/code-review medium` for the rest. Fix what it finds.
3. `bun review-stamp stamp pass`. CI's Review check fails any commit without a
   passing stamp for its exact diff, so a later edit needs a new review and
   stamp. Never stamp without the review. The stamp refuses merge commits:
   rebase onto `main`, never merge it in.

## Merging

One pull request per ask, related changes together, never a stack. Open it ready
for review, not as a draft, turn on auto-merge (squash) and stop: come back only
for a failed check or a conflict.

`main` needs the shared checks from [alxjrvs/ci](https://github.com/alxjrvs/ci):
Test, Audit and Review. Squash-merge only, conventional-commit titles with a
scope (`feat(web):`, `fix(reference):`, `ci:`). Merging into `main` ships it to
staging (https://staging.{{domain}}); production ships by hand, from the Deploy workflow.
