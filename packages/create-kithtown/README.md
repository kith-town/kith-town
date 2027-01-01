# create-kithtown

Start a new game site on [the Kith Framework](https://dev.kith.town):

```bash
bun create kithtown moves.town
bun create kithtown my-site --domain moves.town --name "Moves Town"
bun create kithtown moves.town --rules-repo moves-rules
bun create kithtown moves.town --kith
```

## Frozen at 10.3.0

Since January 2027 this starter stands still while the kit moves on. It still writes a working site, on `kithtown` 10.3.0. Bring that site up to the current kit with [the kit's changelog](https://github.com/kith-town/kith-town/blob/main/packages/kithtown/CHANGELOG.md), one major version at a time.

To thaw it for a real third game, in one pull request:

1. In `.changeset/config.json`, take it out of `ignore` and put `["kithtown", "create-kithtown"]` back in `fixed`. The next release gives it the kit's version.
2. Put `--filter create-kithtown` back in the root `test` and `typecheck` scripts, and take its folder out of `biome.json`'s exclusions.
3. Put a `starter` gate back in `gates.config.ts`, running `bun scripts/starter.ts`, and fix the template until it passes.

## What it writes

It writes a Bun workspace on `kithtown`, pinned to the same version as this package, laid out as Duality.town and SalvageUnion.io are:

- `apps/web`, an Astro site and its Cloudflare Worker, with Discord sign-in, accounts in D1 and the first migration;
- `apps/discord-bot`, a Discord bot on its own Worker, on `kithtown/bot`, with `/rule` and `/roll`;
- `packages/reference`, the game's data as JSON with its schemas, game config and licence, which the site and the bot both read;
- `tools`, what a deploy does, on the kit's `deployPreset`, and the check that the live site answers.

In them:

- the three top sections every Kith Framework game site has, Reference, Builder and Campaigns;
- the kit's page shell and footer, so a short page fits the screen with the footer at its foot, and the footer carries the Kith Framework and JRVS.works stamps;
- `kithtown/astro`'s `/api/info.json`, llms.txt, sitemap, baseline security headers and build refusals;
- one gate registry (`gates.config.ts`: build, Biome, typecheck, tests, the reference data, and the kit's `workers`, `migrations` and `observability` gates) that `bun run check`, the lefthook pre-push and CI all run;
- CI on the shared Test, Audit and Review from [alxjrvs/ci](https://github.com/alxjrvs/ci) at `@v1`, a Deploy that ships the site, then the bot, to staging once CI is green on main and to production by hand, a nightly run, a check of the live site, an alert when main goes red, workflow lint, and Dependabot for the JRVS.works libraries the day they ship (exempt from `bunfig.toml`'s three-day install hold);
- the `kithtown` Claude Code plugin enabled in `.claude/settings.json` (its `base-settings.json`), and an `AGENTS.md` with the family's rules, read by Claude Code through `CLAUDE.md`.

The folder's name is the domain unless `--domain` says otherwise, and the display name is the domain unless `--name` does. It refuses a folder that already holds anything.

`--rules-repo` names the private repo that holds the game's rules text, checked out beside the site: the site gets `bun run rules:find` and `rules:extract` (the `kithtown rules` CLI), a gitignored `rules/` folder, and an `AGENTS.md` section on finding and citing a rule.

`--kith` keeps the site's accounts and campaigns on [Kith.town](https://kith.town), the way its game sites do ([`docs/GAME-SITES.md`](https://github.com/kith-town/kith-town/blob/main/docs/GAME-SITES.md)): sign-in through it on the site's own pages, campaigns to start, join, leave, delete and hand to another GM, their stop sign, the `KithSite` entrypoint it calls, a nightly check, and tests over a fake Kith.town. Without it, nothing in the site calls Kith.town.

MIT. Part of [the Kith Framework](https://dev.kith.town).
