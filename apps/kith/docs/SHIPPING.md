# Shipping

How a change gets from a commit to kith.town. Kith follows The Gnar's
`factory:repo-ruleset` ([TheGnarCo/agent-skills](https://github.com/TheGnarCo/agent-skills/tree/main/factory/skills/repo-ruleset))
with **merge `pr`**, staging on merge and **production by hand**. The `## Shipping` block in
`AGENTS.md` is the short version and wins where the two differ.

## The path

1. **Locally:** the fast gates, the tests the change touches, one `/code-review` and the
   stamp, as the repo root's [`AGENTS.md`](../../../AGENTS.md#before-you-push) says.
   `bun review-stamp stamp pass` writes an `Agent-Reviewed` trailer on each commit.
2. **On the PR:** three checks, all required to merge. They are the shared
   checks from [alxjrvs/ci](https://github.com/alxjrvs/ci) `@v1`, called
   from the kithtown repo's `CI` workflow (`.github/workflows/ci.yml`), which
   runs the kit's check and then `bun run kith:check`.
   - `test / Test`: typecheck, tests and the site build.
   - `audit / Audit`: `bun audit`, failing only on advisories at `high` or
     above that the PR adds. A weekly `audit / Audit (full)` reports
     everything already on main. Accept one in `.github/audit-allow.txt`.
   - `review / Review`: every commit carries a matching, passing stamp. No
     model runs in CI; it proves a passing review was recorded for that exact
     diff, nothing more.
3. **Merge:** squash, by auto-merge once the checks are green.
4. **Deploy:** when the `CI` workflow passes on main (all three checks),
   `deploy-kith.yml` deploys the commit to [staging](#staging) if anything since Kith's last staging deploy
   touches Kith and it is still main's head (`bin/deploy staging`: build, D1 migrations, the last release's styles and scripts kept for a day, `cf deploy`), then
   checks `https://staging.kith.town/healthz` answers: 200 when the Worker and its database do, 503
   when the database doesn't.
5. **Production:** Actions > Deploy Kith > Run workflow, on main (or
   `gh workflow run deploy-kith.yml --ref main`); the daily release of all three sites follows
   [`docs/RELEASING.md`](../../../docs/RELEASING.md). It deploys the commit staging runs, migrations
   included, the same way, and checks `https://kith.town/healthz`. One run can carry several
   merges, so a migration that drops something merges only once the code that stopped using it is
   live on kith.town, not just on staging. `smoke-kith.yml` asks the live pages (`bin/smoke`) every day
   too, and keeps an open `smoke-kith` issue while one fails.
6. **Release:** a verified production deploy is tagged `kith-vYYYY.MM.DD` (UTC; a second deploy
   that day is `.2`, then `.3`) and published as a GitHub release with notes
   generated from its PRs. A tag means "this ran in production and answered".
7. **Red main:** `notify-red.yml` posts once when `CI` (Test, Audit or
   Review) or `Deploy Kith` fails on main, and never when green. Whoever broke it fixes or
   reverts it before anything else lands.

## Staging

`https://staging.kith.town` is the Worker `kith-staging`, `STAGING` in `cloudflare.config.ts`:
its own database (`kith-staging`), bucket and queue, bound to
`staging.salvageunion.io` and `staging.duality.town`, never to a live site.
`TARGET`'s one place is `bin/deploy`'s argument: `bin/deploy staging` builds with
`KITH_ORIGIN=https://staging.kith.town` (what `src/origins.ts` and `@kithtown/core/kith` read),
migrates `kith-staging` and deploys with `--mode staging`. A new binding reaches both; what
differs goes in both `PRODUCTION` and `STAGING`.

It signs in with the live Discord application (`https://staging.kith.town/console/callback` is one
of its redirects), and everything it sends to Discord goes to one channel, #staging-general in
Kith.town's server, by that channel's webhook (`src/discord/staging.ts`). It holds no bot token, so
no campaign on it can reach another channel or a person. `staging.sql` connects every
circle and campaign made there, so nobody picks a server. `ALERTS_CHANNEL_ID` (#alerts, where
production says Kith's own trouble) is left out of its vars for the same reason. Not on staging: slash commands and
buttons (Discord sends them to the live Worker), and real events, roles, threads and invites
(the channel shows what would have been sent).

Its secrets are set once by hand, on `kith-staging` only:
`bunx cf workers secrets update <NAME> --worker kith-staging --type secret_text` (the value on stdin) for `DISCORD_WEBHOOK_URL`, `DISCORD_APPLICATION_ID`,
`DISCORD_CLIENT_SECRET` and `CONSOLE_SESSION_SECRET` (its own, not production's). If one ever
goes in the `kith-town-ci` Environment, start its key with `STAGING_KITH_`, never `KITH_`: every
production deploy pushes `KITH_` keys to the live Worker.

## Ways out

| Stuck on | Way out |
|----------|---------|
| A commit without its stamp | review it and `bun review-stamp stamp pass` (on a branch), or `bun review-stamp vouch <sha>` (on main) |
| A bad commit on main | `git revert <sha>` in a PR; a pure revert needs no stamp |
| An advisory you accept | its ID and a `# reason` in `.github/audit-allow.txt` |
| A deploy that went out bad | `bunx wrangler rollback --name kith` to the last good version (the release before it), then revert the commit and, once staging runs the revert, run Deploy Kith by hand. Not across the first deploy that declared the Durable Objects as `exports` (`cloudflare.config.ts`): Cloudflare takes no Worker back to `migrations`, so fix that one forward |

Migrations expand, then contract, so the release before runs on the new
schema and a Worker rollback never needs a schema rollback. The `migrations` gate
(`gates.config.ts`) refuses one that drops or renames without a `-- contract:` line saying
no deployed Worker still reads it. The line can't make a rebuild of a referenced table
safe: that empties the tables that point at it (`GOTCHAS.md`).

## Credentials

They live in the `kith-town-ci` 1Password Environment, not in GitHub, which holds only
`OP_SERVICE_ACCOUNT_TOKEN` (that Environment's service account, read-only) and the variable
`OP_ENVIRONMENT_ID`. The shared Deploy loads them into the job, masked.

- `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` deploy.
- A key that starts with `KITH_` is one of the Worker's runtime secrets (`KITH_DISCORD_BOT_TOKEN`
  is its `DISCORD_BOT_TOKEN`), pushed by every production deploy. Edit it in 1Password, never with
  `cf workers secrets update`, or the next deploy overwrites the change.
- `KITH_PUSH_KEY` signs notifications to people's devices (`src/notify/web-push.ts`): a pair made with
  `bun scripts/push-key.ts`. Without it nobody is offered them. A new one stops every device that was
  added, until its owner turns notifications on there again. Staging's is its own, set by hand as
  `PUSH_KEY`.
- `KITH_DISCORD_APPLICATION_ID`, `KITH_DISCORD_BOT_TOKEN` and `KITH_DISCORD_GUILD_ID` also register
  the slash commands after a production deploy (`scripts/register-commands.ts`).
- `SLACK_ALERTS_WEBHOOK_URL` is the webhook for a red main: a Discord one, for #alerts, with
  `/slack` on its end.
