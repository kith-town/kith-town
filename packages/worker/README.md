# kithtown/worker

The server half of an SRD site on Cloudflare Workers, one package with an entry per job. Import only the entries a site uses.

| Entry | What it is |
| --- | --- |
| `kithtown/worker` | `json`: the JSON answer every route gives; `notFoundPage(request, env.ASSETS)`: a miss the Worker answers, as the site's 404 page with a 404 status no cache keeps |
| `kithtown/worker/auth` | `createAuth`: Discord sign-in (OAuth with PKCE, through arctic), accounts and sessions in D1, the session in an HttpOnly cookie. `identityOf(request)` tells every other route who is calling (`Identity`). `delete-account` (POST) and `export-account` (GET, a JSON download) run the site's `removeAccount` and `exportAccount` (export is served only where the site sets it). Opt-ins: `testSignIn` (email-and-password test accounts, never in production), `password` (email-and-password accounts: create account, sign in, forgot and reset password, confirm email, change password; rate-limited, PBKDF2 per-account salt, links kept only as hashes; needs `PASSWORD_SIGN_IN_SQL`, mails through `cloudflareMailer`), `google` (Google sign-in, `GOOGLE_SIGN_IN_SQL`); a signed-in player attaches Discord or Google with `?link=1`, never by matching email; attached Discord lives in `linked_discord_id` (`LINKED_DISCORD_SQL`), so the account stays `account:<id>` to the rooms and `Identity.discord` carries the real id |
| `kithtown/worker/backup` | Backup files (`backupFormat`: an envelope per site and kind, refused in words when it is the wrong kind or newer) |
| `kithtown/worker/d1` | `Sql`, `d1Sql`, `D1Like`, and `SIGN_IN_SQL`, the `accounts` and `sessions` tables for a site's migrations (`TEST_SIGN_IN_SQL` adds the test seam's columns) |
| `kithtown/worker/d1/testing` | `testDatabase()`: a site's database in memory on `bun:sqlite` with its migrations applied, behind both `Sql` and D1's statement API (`batch` is all or none). Bun only |
| `kithtown/worker/errors` | `reportError`, and `handleErrorReport` for `/__errors`, where the browser posts. Workers Issues is the tracker, with no SDK |
| `kithtown/worker/errors/browser` | `createBrowserObservability`: uncaught errors and rejections, `captureException`, browser noise dropped, a cap per page, and one reload when a deploy removes a chunk |
| `kithtown/worker/photos` | Player pictures in R2: `readPhoto` (WebP, JPEG or PNG under a ceiling, checked by its first bytes), `newPhotoKey`, `putPhoto` (marked with its uploader), `servePhoto` (cached for a year, `nosniff`) and `dropPhotos` (deletes what nothing holds and the same person uploaded). The site keeps its route, sign-in and words |
| `kithtown/worker/feedback` | A site's feedback desk: `feedbackDesk({ to, name, sources })` gives `accept` (a player's suggestion or report, held to its length and five a day per sender, written to D1), `sweep` (the hourly cron: emails waiting notes to the site's own address through its `send_email` binding, with no name on them, then drops their text; without the binding they wait, a week at most) and `dropOf` (an account's notes, when it goes). `FEEDBACK_SQL` is the table; `feedbackPage` keeps only a site path. The site keeps its form, bot command and words |
| `kithtown/worker/usage` | Which parts of a site get used, counted without knowing who: `handleUsage` at `USAGE_PATH` (`/__usage`) takes the browser's page views; each is one Workers Analytics Engine point (site, event, route with its ids taken out by `routeOf`; a site whose addresses hold lowercase names or word-list codes passes its own `route`). Never a cookie, an address, an account, a query or a hash; without a binding nothing is written |
| `kithtown/worker/usage/browser` | `countViews()` (this page, then every `pushState`, back or forward and `astro:page-load`), each sent with `sendBeacon`. Nothing is sent when the browser asks not to be tracked (Global Privacy Control or Do Not Track) |
| `kithtown/kith/worker` | A game site's side of Kith, the same on every site ([`docs/GAME-SITES.md`](../../docs/GAME-SITES.md)). `kithCampaigns(site)` does everything that is done with a site's campaigns: starting, joining, leaving, renaming, handing over and deleting one, its invites, Kith side, safety tools and wiki, taking Kith's copies, its Discord channel, an account that goes and the nightly check, over the tables of `KITH_CAMPAIGNS_SQL`. `site` is a `CampaignSite`, what is the site's own. What it won't do is a `CampaignRefusal`: a `code`, a `status` and words for the reader, which `CampaignSite.words` replaces. `answerCampaigns(request, { campaigns, path, me, show, list? })` answers the same over HTTP, or null for an address that is the site's own. `kithEntrypoint(WorkerEntrypoint, of)` is the class a site's `KithSite` extends, which answers Kith's binding and nobody else. `notAwaySql(id)` is for the site's own reads: which campaigns are on show. The stop sign: `stopsInD1(sql)` keeps it for a site with no live rooms (`KITH_STOPS_SQL`); a room keeps its own by `pressStop`, `liftStop`, `stopSeen` (the GM alone is given a name), `stopTaken`, `forgetStopPresser` and `hearKithStop`, and tells Kith by `pressKithStop` and `resumeKithStop`. `tellStop` sends the alert through Kith, or by the site's own bot where Kith won't |
| `kithtown/kith/worker/packs` | A site's pack shelf: `packShelf(db, { tables?, key?, group? })` gives `listed` (packs players list for everyone, not hidden, newest first, or one group's), `standing`, `report` (one per reader, never their own, a reason held to `REPORT_REASON_MAX`), `setHidden` and `dismiss` (a site admin's), `queue` (reported and hidden, for the admin page), `reportsBy` (account export) and the `list`, `unlist` and `forget` statements for the site's own batches. `packShelfSql` is the tables; a site with older tables names its own. What a pack holds is the site's own |
| `kithtown/kith/worker/rooms` | Live tables on Durable Objects with WebSocket hibernation: `RoomHub` (each member's own view, removed members closed), `acceptSocket`, `toRoom` (the Worker names the member, never the browser), presence, `migrateRoom` for room storage, `dumpRoom`/`loadRoom` for backups that outlast the 30-day recovery, and `archiveRooms`, the nightly run that writes every room's dump to R2 with a manifest |

```ts
import { cloudflareMailer, createAuth } from 'kithtown/worker/auth'
import { d1Sql } from 'kithtown/worker/d1'
import { ERROR_REPORT_PATH, handleErrorReport } from 'kithtown/worker/errors'

const auth = createAuth({
  sql: d1Sql(env.SHARED),
  discord: env.DISCORD_CLIENT_ID
    ? { clientId: env.DISCORD_CLIENT_ID, clientSecret: env.DISCORD_CLIENT_SECRET }
    : undefined,
  cookiePrefix: 'dt',
  frontDoor: '/build/',
  removeAccount: async who => {
    await forgetCharacters(who.accountId)
    return null
  },
  // GET /auth/export-account/: the sign-in plus these sections, as one JSON download
  exportAccount: async who => ({ characters: await listCharacters(who.accountId) }),
  // Email and password (migrations: PASSWORD_SIGN_IN_SQL, LINKED_DISCORD_SQL); EMAIL is a `send_email` binding
  password: {
    site: 'Duality Town',
    mail: env.EMAIL ? cloudflareMailer(env.EMAIL, 'sign-in@duality.town', 'Duality Town') : undefined
  }
})
if (url.pathname === ERROR_REPORT_PATH)
  return handleErrorReport(request, { app: 'web', limiter: env.ERROR_REPORT_LIMIT })
const answer = await auth.handle(request, ctx) // ctx: forgot-password mails after answering
const who = await auth.identityOf(request)
```

```ts
// in the page, after init and before anything lazy loads
import { createBrowserObservability, ERROR_REPORT_PATH } from 'kithtown/worker/errors/browser'
const observability = createBrowserObservability()
observability.init({ endpoint: ERROR_REPORT_PATH, release: import.meta.env.VITE_COMMIT_REF })
observability.installChunkRecovery()
```

`installChunkRecovery` reloads the page once when a script it loads on demand is gone after a deploy. Offline it leaves the page alone and the import fails, so handle that where you import.

`firstLoadHeadScript()` is an inline script for the top of the head, ahead of every stylesheet: a page whose own stylesheet or script fails while it first loads (a deploy still reaching everywhere) reloads, three times at most, then not again for five minutes.

Never logged: a page's query or hash (stripped from every URL in a report), what a player wrote, an address (the rate limiter's key only).

MIT. Part of [the Kith Framework](https://dev.kith.town).
