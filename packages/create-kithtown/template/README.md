# {{name}}

A tabletop game site built on [the Kith Framework](https://dev.kith.town), at https://{{domain}}.

- `apps/web`: the site: Astro pages, and the `{{worker}}` Cloudflare Worker with sign-in on D1.
{{#kith}}
  Its campaigns are kept on Kith.town.
{{/kith}}
- `apps/discord-bot`: the Discord bot, `/rule` and `/roll`, on its own Worker (`{{worker}}-discord-bot`).
- `packages/reference`: the game's data as JSON, its schemas and its licence, which both apps read.
- `tools`: what a deploy does (`workers-builds.ts`).

## Fill in first

1. `packages/reference/lib/game.ts`: the game, its books and the licence its rules text is used under. Say the same in `apps/web/src/llms.ts`, `apps/web/src/pages/license.astro` and the footer note in `apps/web/src/layouts/Base.astro`.
2. `packages/reference/data/rules.json`: the rules, in place of the sample entry. A new collection is a schema in `lib/schemas.ts`, a data file and its pages.
3. `apps/web/src/styles/global.css`: the site's colours and fonts, as `--st-*` roles over the Sage theme.
4. `apps/web/src/pages/index.astro`: what the game is, in a sentence or two.
5. `apps/web/public/favicon.svg`: the site's mark.

## Before the first deploy

1. Add the domain's zone to the Cloudflare account, with a Redirect Rule that sends `www.{{domain}}` to `https://{{domain}}` (sign-in works on the one address).
2. Sign in with `bunx cf auth login`, then make the database, `bunx cf d1 create --name {{worker}}-shared`, and add the `uuid` it prints as the `id` in `apps/web/database.ts`.

`.github/workflows/deploy.yml` then deploys the site and the bot once CI is green on main, with the Cloudflare token from the 1Password Environment the org's `OP_SERVICE_ACCOUNT_TOKEN` secret and `OP_ENVIRONMENT_ID` variable name.

## Turn on Discord

One Discord application serves sign-in and the bot. Until it is set up, sign-in answers 503 and the bot refuses every request.

1. Put its application id and public key in `apps/discord-bot/cloudflare.config.ts` and deploy, then set its Interactions Endpoint URL to the bot's workers.dev address.
2. For sign-in, list `https://{{domain}}/auth/callback/` as a redirect, run `bunx cf workers secrets update DISCORD_CLIENT_ID --worker {{worker}} --type secret_text` and the same for `DISCORD_CLIENT_SECRET`, each value piped in on stdin with no spaces or line end around it, and link to `/auth/sign-in/`.
3. Register the slash commands with `bun --filter discord-bot register`, with `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` set, or have each deploy do it (the `bot` job in `deploy.yml` says how).

{{#kith}}
## Join Kith.town

Accounts and campaigns are kept on Kith.town, the same way on every game site ([how](https://github.com/kith-town/kith-town/blob/main/docs/GAME-SITES.md)). The site's half is written: sign-in (`src/worker/auth.ts`), its campaigns (`src/worker/kith.ts`, `src/worker/campaigns.ts`) and Kith.town's calls to it (`KithSite` in `src/worker/index.ts`).

1. Add this site to Kith.town as `{{worker}}`: an entry in its `apps/kith/src/game-sites.ts`, with its binding. Until then nobody can sign in with a Kith.town account.
2. Deploy this site first, then Kith.town: Kith.town's binding needs `KithSite` to be there.
3. As the site grows, answer who plays which character in `characters` (`src/worker/kith.ts`), and add `channels` there once the bot posts a campaign's news.

A local build signs in with Discord, and its campaigns are its own.

{{/kith}}
## Develop

```bash
bun install
bun run dev        # the site and its Worker, with a local D1
bun run build      # the site and its Worker, into apps/web/.cloudflare/
bun run preview    # a build that reads apps/web/.dev.vars, as Cloudflare serves it
bun run check      # every gate in gates.config.ts; CI runs the same
```

Every site has three top sections, in this order: Reference (`/rules/`), Builder (`/build/`) and Campaigns (`/campaigns/`). No page scrolls unless its content needs it: the kit's page shell keeps the footer at the foot of a short page, in the flow, never fixed.
