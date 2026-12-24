# Shipping

How a change gets from a commit to kith.town. Kith follows The Gnar's
`factory:repo-ruleset` ([TheGnarCo/agent-skills](https://github.com/TheGnarCo/agent-skills/tree/main/factory/skills/repo-ruleset))
with **merge `pr`**, staging on merge and **production by hand**. The `## Shipping` block in
`AGENTS.md` is the short version and wins where the two differ.

## The path

1. **Locally:** `bun run typecheck`, `bun run test`, then `/code-review` on the
   diff (ideally from a session that didn't write it) until it passes. Then
   `bun review-stamp stamp pass --base <the PR's base>`
   writes an `Agent-Reviewed` trailer on each commit. When the review changed
   the code, the commit body lists each finding and what was done. There is no
   pre-push hook: run `bun run kith:check` at the repo root before you push.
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
3. **Merge:** squash, once green. The stack workflow (the kithtown plugin's `stack` skill)
   still applies: bottom PR first, and a human reads it.
4. **Deploy:** when the `CI` workflow passes on main (all three checks),
   `deploy-kith.yml` deploys the commit to [staging](#staging) if anything since Kith's last staging deploy
   touches Kith and it is still main's head (`bin/deploy staging`: build, D1 migrations, `cf deploy`), then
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
differs goes in both `PRODUCTION` and `STAGING`. Google Calendar is off there while
`GOOGLE_CALENDAR_ID` is unset.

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

## Admin steps (Jrvs)

These need repo admin, which an agent here doesn't have. They were written for
the kith-town repo; in kithtown the deploy runs in the `kith` environment and the
health URL is fixed in `deploy-kith.yml`.

1. **Rulesets.** Until 2026-11-21 `default-branch-protection` required a PR and
   `quality-checks`, with no bypass. It was swapped for the factory's two rulesets
   (history lock; PR plus `CI`, `Audit`, `Review` from GitHub Actions,
   squash or rebase only, admins bypass, maintainers bypass only by PR) from a
   checkout of TheGnarCo/agent-skills:

   ```sh
   node factory/skills/repo-ruleset/scripts/ruleset.mjs apply --repo alxjrvs/kith-town \
     --merge pr --deploy production --adopt --dry-run   # look, then drop --dry-run
   ```

   It also restricts the `production` environment to main, sets the workflow
   token to read-only, and turns on Dependabot and secret push protection.
   It doesn't touch the old ruleset (another name), so delete that one too:
   `gh api -X DELETE repos/alxjrvs/kith-town/rulesets/23124853`.
   Done 2026-11-21; the old `quality-checks` job is gone.
   With the move to alxjrvs/ci (2026-12-10) the ruleset's required checks
   change to `test / Test`, `audit / Audit` and `review / Review`, replacing
   `CI`, `Audit` and `Review`. Switch them when that PR merges: a PR without
   the new workflow can't report the new names, and one with it can't report
   the old ones.
2. **Production environment.** Workflow credentials live in the
   `kith-town-ci` 1Password Environment, not in GitHub: `CLOUDFLARE_API_TOKEN`,
   `CLOUDFLARE_ACCOUNT_ID` and `SLACK_ALERTS_WEBHOOK_URL`. GitHub holds only
   `OP_SERVICE_ACCOUNT_TOKEN` (the `kith-town-ci` service account, read-only on
   that Environment) and the variable `OP_ENVIRONMENT_ID`, both set on the
   jrvs-works org. The deploy runs in the `kith` environment and checks
   `https://kith.town/healthz`, fixed in `deploy-kith.yml`, which runs the shared Deploy from
   alxjrvs/ci; its `op-env` action loads the values into the job, masked. The Worker's runtime secrets live there too,
   prefixed `KITH_` (`KITH_DISCORD_BOT_TOKEN` is the Worker's
   `DISCORD_BOT_TOKEN`); each deploy pushes them with
   the shared Deploy's `worker-secrets` action. Edit them in 1Password, never with
   `cf workers secrets update`, or the next deploy overwrites the change.
   The deploy also loads `KITH_DISCORD_APPLICATION_ID`, `KITH_DISCORD_BOT_TOKEN`
   and `KITH_DISCORD_GUILD_ID` itself, and after `cf deploy` runs
   `scripts/register-commands.ts` with them, so a deploy that changes the slash
   commands registers them too; nobody runs `commands:register` by hand.
3. **Red-main alerts.** Add `SLACK_ALERTS_WEBHOOK_URL` to the `kith-town-ci`
   Environment. A Discord channel works: create a webhook on it and append
   `/slack` to its URL. Until then the workflow warns and stays green.
4. **Optional:** a tag ruleset on `kith-v*` (no update, no deletion) so a release
   tag can't be moved.
