# Restoring a database

How to get a site's data back after a bad change or a lost database.

## What is kept

| | Kept | Holds |
|---|---|---|
| Cloudflare's own rewind (Time Travel) | 30 days, any minute | One whole database, put back in place. Gone if the database is deleted |
| Nightly copies, R2 `db-copies` | 30 days, one a night | `orrey` (Kith.town), `su-shared` (SalvageUnion.io), `dh-shared` (Duality.town) |
| SalvageUnion.io's rooms, R2 `su-archive` | 90 days, one a night | Its characters and campaigns, which are not in a database: its `docs/ops/room-backups.md` |

`.github/workflows/copy-databases.yml` makes the copies each morning (due at 07:41 UTC, but GitHub starts it hours late)
(`scripts/copy-databases.ts`): `<night>/<database>.sql.gz`, then `<night>/manifest.json` with every
table's row count (`partial.json` instead when one failed: the others in it can still be
restored) and `<night>/usage.json`, the totals Kith.town posts to Discord on Mondays
(`scripts/usage-totals.ts`). A copy is loaded and counted against the live database before it is kept. The
bucket refuses to change or delete a copy for 29 days and deletes it after 30. Then every copy
is restored into a throwaway database, counted again, and that database deleted.

No whole copy by 18:07 UTC, or one that didn't restore, and Kith.town says so in #alerts. Read the run, fix it, and run
Actions > Copy databases by hand.

## Which one to use

- **A bad change in the last 30 days, database still there:** Time Travel. It loses everything
  written since that minute, for everybody. Note the bookmark it prints: that undoes it.
  `bunx wrangler d1 time-travel restore <database> --timestamp=<time>`
- **A few people's rows:** restore a copy into a new database (below), and copy only those rows
  across with a reviewed script.
- **The database is gone:** Cloudflare can undelete one for 7 days. Otherwise restore the newest
  copy and point the site at it.

## Restore a copy

1. Actions > Copy databases > Run workflow: `restore`, the database, and a night (empty for the
   newest). It makes a new database, checks every table's rows and prints its id. It never
   writes to a live one. (Loading a `.sql.gz` with `wrangler` instead fails with "no such table":
   Cloudflare writes rows before the tables they point at, and the script reorders them.)
2. Look at it with SELECTs before anybody depends on it.
3. To put a site on it, change the database's id and name in that site's
   `apps/*/cloudflare.config.ts`, everywhere else the old id appears in the repo
   (`git grep <old id>`). In `scripts/copy-databases.ts` change only the id: the name there is the
   copies' name, and has to stay. Then release it by
   [`RELEASING.md`](RELEASING.md).
4. Erase again anyone who deleted their account after that night: the copy still has them.
5. Delete the restored database once nothing needs it.

The two other sites remember ids from the lost one. After putting one site back, open a linked
campaign on each.
