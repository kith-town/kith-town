# Releasing to production

How Kith.town, Duality.town and SalvageUnion.io go live, start to finish. A merge only reaches
staging; production is a run somebody starts. How one Kith.town change travels, and how its
staging is set up, is in [`apps/kith/docs/SHIPPING.md`](../apps/kith/docs/SHIPPING.md).

## When

Once a day, about 9 AM Eastern. A second, evening release only if something is still waiting.
A fix for a broken live site goes at once. Anything green on main that looks right on staging may
ship without asking (Jrvs, 22 Dec 2026).

## Steps

1. **See what waits:** `scripts/release.sh status`. Per site it prints the live commit, which the
   site itself says (`https://kith.town/release.json`, the same on each), what
   staging runs, how its last nightly went, the merges since (`*` is on staging), the migrations
   and Cloudflare config among them, and any run on main that is going or failed. A site with nothing marked `*`
   needs no release. One with only CI, test or docs changes can wait for the next real change.
2. **Get staging current:** wait for a newest commit without a `*` with
   `scripts/release.sh staged <site> <sha>`. Kith.town skips commits that touch nothing of Kith's
   (docs, this script), so those never get a `*` and need no release. If a staging deploy failed,
   read why, and re-run its failed jobs once at most.
3. **Read every migration and config change** listed in step 1:
   - One that drops or renames something ships only when the code that stopped using it is
     already live. If both are waiting in the same release, hold that site and say so.
   - One that changes people's records, or queues messages to them, is checked against the live
     data first.
4. **Check no game is on:** in Kith.town's live database (D1 `orrey`), no session may be running
   or start within the hour. Times are Unix seconds:
   `SELECT starts_at, ends_at FROM sessions WHERE ends_at > unixepoch() AND state NOT IN ('CANCELLED', 'PLAYED') ORDER BY starts_at LIMIT 5`
5. **Look at staging:** `bun scripts/look.ts <site> staging /a/changed/page/ …` opens the site's
   usual pages and the ones the waiting merges changed, signed out, at desktop and phone width. It
   says which are broken and saves a picture of each: read the changed ones. It runs in a cloud
   thread. A change only a signed-in person sees is looked at in Chrome on Jrvs's Linux
   computer, never the Mac's; if that isn't connected, say which change nobody looked at and go on.
   Google sign-in doesn't work on staging, which has no credentials for it.
6. **Ship, one site at a time, Kith.town first**, then the game sites, which depend on it:
   `scripts/release.sh ship kith <sha>`, then `duality`, then `su`, each with the commit staging
   runs. It refuses if staging runs anything else, the site's last nightly on main is red
   or tested a newer commit, or a usual page of staging's is broken in a browser on GitHub
   (`look.yml`). It waits for the run (up to 10 minutes), says `Live: <sha>` once the site does,
   and opens the live site's pages the same way. If Kith.town's fails, don't ship the game sites.
   Each run then publishes a GitHub release of what went live, with its pull requests:
   `kith-vYYYY.MM.DD` for Kith.town, `vYYYY.MM.DD` for the game sites. Nothing else makes one for
   a site, so its newest release is what players have.
7. **Look at the live sites** too, one changed page each: `bun scripts/look.ts <site> production /page/`. After a sign-in change, check
   that both Discord and Google sign-in reach their own pages, on every site. Only read: never
   change data on a live site to test it.
8. **Report** what shipped, by site, and anything held and why.

## When something goes wrong

- **The run failed:** read its log. A GitHub 500 or Cloudflare error 10013 passes by itself, so
  run `scripts/release.sh ship` again, once; re-running only the failed jobs is refused. Anything
  else is a bug: fix it on main, and it ships through staging. A game site can be live with its
  bot still on the old commit, so say so and finish it soon.
- **`The nightly is red`:** fix what failed on main, run the nightly again on main with the command
  it prints (about 15 minutes), and ship when that is green. Kith.town has no nightly, and a
  failed `production-smoke` doesn't count, since it reads the live site. Only a fix for a broken
  live site goes past a red nightly: start that site's `deploy.yml` on main by hand.
- **`It passed, but shipped …`:** staging moved while the run started. Look at the newer commit as
  in steps 3 and 5. The site is live on it.
- **`A page of staging's is broken`:** the `FAIL` lines above it say which and how. Fix it on main,
  or run `scripts/release.sh ship` again if GitHub's own run fell over.
- **The live site is broken:** fix forward, or revert on main and ship the revert. Rolling back
  has limits: migrations don't roll back, older Kith.town code reads a column that is gone
  (`users.discord_id`, now `person_id`), and older game-site code reads campaign links from tables
  nothing writes any more. Never go earlier than Kith.town `e836961`, Duality.town `5975545` or
  SalvageUnion.io `90e50dc`.

## Traps

- GitHub labels a production run with main's head, but it ships what staging runs. The truth is
  what the site says at `/release.json`. A release from before it did says nothing there, and the
  script reads the `Shipping <sha>` notice in the run's Gate job instead.
- Staging skips a green commit that is no longer main's head, so merges in quick succession keep
  it behind. Let the last one finish.
