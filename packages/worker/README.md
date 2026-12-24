# @kithtown/worker

The server half of an SRD site on Cloudflare Workers, one package with an entry per job. Import only the entries a site uses.

| Entry | What it is |
| --- | --- |
| `@kithtown/worker` | `json`, `errorJson`, `redirect`, `readCookie`, `setCookie`, `sameOrigin`, `sitePath`: answers every route gives the same way; `notFoundPage(request, env.ASSETS)`: a miss the Worker answers, as the site's 404 page with a 404 status no cache keeps |
| `@kithtown/worker/auth` | `createAuth`: Discord sign-in (OAuth with PKCE, through arctic), accounts and sessions in D1, the session in an HttpOnly cookie. `identityOf(request)` tells every other route who is calling (`Identity`). `delete-account` (POST) and `export-account` (GET, a JSON download) run the site's `removeAccount` and `exportAccount` (export is served only where the site sets it). Opt-ins: `activity` (a Discord Activity's frame signs in, cookies partitioned), `callbackOrigin` + `previewSuffix` (preview builds on the site's own domain sign in through the one listed callback), `testSignIn` (email-and-password test accounts, never in production), `password` (email-and-password accounts: create account, sign in, forgot and reset password, confirm email, change password; rate-limited, PBKDF2 per-account salt, links kept only as hashes; needs `PASSWORD_SIGN_IN_SQL`, mails through `cloudflareMailer`), `google` (Google sign-in, `GOOGLE_SIGN_IN_SQL`); a signed-in player attaches Discord or Google with `?link=1`, never by matching email; attached Discord lives in `linked_discord_id` (`LINKED_DISCORD_SQL`), so the account stays `account:<id>` to the rooms and `Identity.discord` carries the real id |
| `@kithtown/worker/backup` | Backup files (`backupFormat`: an envelope per site and kind, refused in words when it is the wrong kind or newer), `planImport` (merges without duplicates, renaming a taken id), and read-only share links in D1 (`createShares`, `sharesSql`) |
| `@kithtown/worker/d1` | `Sql`, `d1Sql`, `D1Like`, `parseJson`, and `SIGN_IN_SQL`, the `accounts` and `sessions` tables for a site's migrations (`TEST_SIGN_IN_SQL` adds the test seam's columns) |
| `@kithtown/worker/d1/testing` | `testDatabase()`: a site's database in memory on `bun:sqlite` with its migrations applied, behind both `Sql` and D1's statement API (`batch` is all or none). Bun only |
| `@kithtown/worker/errors` | `reportError`, and `handleErrorReport` for `/__errors`, where the browser posts. Workers Issues is the tracker, with no SDK |
| `@kithtown/worker/errors/browser` | `createBrowserObservability`: uncaught errors and rejections, `captureException`, browser noise dropped, a cap per page, and one reload when a deploy removes a chunk |
| `@kithtown/worker/errors/check` | Pure checks for a site's gate: `wranglerProblems`, `cspProblems`, `wiringProblems` |
| `@kithtown/worker/activity` | A Discord Activity on the Worker: `serveActivityLaunch` (Discord's launch at the root gets the app's shell, optionally rewritten), `isActivityLaunch`, and the checked-in URL Mappings (`ActivityMappings`): `mappingProblems` (well formed, a root, only the site's own hosts, never a preview build), `probeMappings` (live: each probe through `<client id>.discordsays.com` answers the same status and body as its target, which must answer the probe's `expect`, 200 unless given), `browserMappings` (those to another host than the root's). Sign-in is `createAuth`'s `activity` |
| `@kithtown/worker/activity/browser` | The Activity in the frame, with the site's own SDK (never imported here): `launchOf`, `inActivityFrame`, `startActivity` (client id, SDK `authorize`, the Worker's trade, `authenticate`, then who is in it and the layout mode, kept current in `createActivityStore`), `mapActivityUrls` (`patchUrlMappings` in the frame only), `activityLinkTarget` (a route of the app, or out to the player's browser). The site keeps its screens and words |
| `@kithtown/worker/activity/mappings` | The URL Mappings checks alone, with no Workers types: for a site's gate |
| `@kithtown/worker/photos` | Player pictures in R2: `readPhoto` (WebP, JPEG or PNG under a ceiling, checked by its first bytes), `newPhotoKey`, `putPhoto` (marked with its uploader), `servePhoto` (cached for a year, `nosniff`) and `dropPhotos` (deletes what nothing holds and the same person uploaded). The site keeps its route, sign-in and words |
| `@kithtown/worker/feedback` | A site's feedback desk: `feedbackDesk({ repo, userAgent, sources })` gives `accept` (a player's suggestion or report, held to its length and five a day per sender, written to D1), `sweep` (the hourly cron: files waiting notes as labelled GitHub issues with no name on them, then drops their text; without a token they wait, a week at most) and `dropOf` (an account's notes, when it goes). `FEEDBACK_SQL` is the table; `feedbackPage` keeps only a site path. The site keeps its form, bot command and words |
| `@kithtown/worker/usage` | Which parts of a site get used, counted without knowing who: `handleUsage` at `USAGE_PATH` (`/__usage`) takes the browser's page views, `countUsage` a Worker's own events; each is one Workers Analytics Engine point (site, event, route with its ids taken out by `routeOf`; a site whose addresses hold lowercase names or word-list codes passes its own `route`; `origins` adds a Discord Activity frame's origin). Never a cookie, an address, an account, a query or a hash; without a binding nothing is written |
| `@kithtown/worker/usage/browser` | `countViews()` (this page, then every `pushState`, back or forward and `astro:page-load`), `countView`, `countEvent`, each sent with `sendBeacon`. Nothing is sent when the browser asks not to be tracked (Global Privacy Control or Do Not Track) |
| `@kithtown/worker/kith` | A game site's side of Kith: `kithSiteAnswer` answers a call to the site's `KithSite` entrypoint (Kith's binding only, a `ProvisionRefusal` in words, anything else kept back); `provisionInput` and `adoptInput` check what Kith sends; `siteGateway` (8 s timeout), `kithTableOf`, `linkKithTable`, `answerKithSession`, `syncKithSeat` (null takes the site's own character off) and `pressKithStop` reach Kith as the player, each refusal a `KithRefusal` code the site words its own way. The site keeps where a link is stored, its channel binding and its `KithSite` class The stop sign, which Kith.town keeps for every site: `pressKithStop` and `resumeKithStop` send a press and its lifting, `KithSite.stopped` hears each change, and a site's room keeps its own copy by `pressStop`, `liftStop`, `stopSeen` (the GM alone is given a name) and `hearKithStop`, so the pause shows at once and holds while Kith.town is away. `tellStop` sends the alert through Kith.town, or by the site's own bot where Kith.town won't. |
| `@kithtown/worker/kith/packs` | A site's pack shelf: `packShelf(db, { tables?, key?, group? })` gives `listed` (packs players list for everyone, not hidden, newest first, or one group's), `standing`, `report` (one per reader, never their own, a reason held to `REPORT_REASON_MAX`), `setHidden` and `dismiss` (a site admin's), `queue` (reported and hidden, for the admin page), `reportsBy` (account export) and the `list`, `unlist` and `forget` statements for the site's own batches. `packShelfSql` is the tables; a site with older tables names its own. The pack model and licence tick are `@kithtown/core`'s |
| `@kithtown/worker/kith/rooms` | Live tables on Durable Objects with WebSocket hibernation: `RoomHub` (each member's own view, removed members closed), `acceptSocket`, `toRoom` (the Worker names the member, never the browser), `readMessage`, presence, `migrateRoom` for room storage, `dumpRoom`/`loadRoom` for backups that outlast the 30-day recovery, and `archiveRooms`, the nightly run that writes every room's dump to R2 with a manifest |

```ts
import { cloudflareMailer, createAuth } from '@kithtown/worker/auth'
import { d1Sql } from '@kithtown/worker/d1'
import { ERROR_REPORT_PATH, handleErrorReport } from '@kithtown/worker/errors'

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
import { createBrowserObservability, ERROR_REPORT_PATH } from '@kithtown/worker/errors/browser'
const observability = createBrowserObservability()
observability.init({ endpoint: ERROR_REPORT_PATH, release: import.meta.env.VITE_COMMIT_REF })
observability.installChunkRecovery()
```

`installChunkRecovery` reloads the page once when a script it loads on demand is gone after a deploy. Offline it leaves the page alone and the import fails, so handle that where you import.

Never logged: a page's query or hash (stripped from every URL in a report), what a player wrote, an address (the rate limiter's key only).

MIT. Part of [the Kith Framework](https://dev.kith.town).
