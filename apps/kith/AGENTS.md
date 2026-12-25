# AGENTS.md

For every coding agent. The repo root's `AGENTS.md` covers the kit, review and merging; this
file covers Kith: the rules that are easy to violate by accident. `web/` is its site, beside the
Worker. It takes the kit from the workspace, so a kit change and Kith's use of it land together.
Its first specification and older issues are in the archived
[alxjrvs/kith-town](https://github.com/alxjrvs/kith-town/issues/1).

## Invariants

- **Messages are send-only.** Never call the channel message-edit endpoint. The only write
  to an existing message is `UPDATE_MESSAGE` (type 7) as the response to an interaction
  that came *from* that message.
- **Kith's database is the source of truth.** Discord is a projection. Never
  read state back out of a Discord message.
- **Words live in D1's `words` table; state lives in its own tables.** Every word people
  write about their own tables (game copy, characters, links) is
  an entry of a collection in `words`, read through `src/cms/`; media are in the `MEDIA`
  R2 bucket. A campaign's wiki has its own tables too, as every save of a page is kept
  (`src/hub/wiki.ts`). EmDash (kith-cms) is retired: never bring back a CMS binding. Anything a
  rule reads (rosters, attendance, schedules, signups, visibility of a table) stays in
  its own tables. A player's own character stays on their roster row, and a session's
  episode name on the session row. The site's own copy (its front page, the games hub)
  is neither: it is code, in `src/site-copy.ts`, and changes by pull request. `docs/CMS.md`.
- **A campaign never needs Discord** (Jrvs, Dec 22: "That is just a helpful addition").
  A circle may have no server and a person no Discord, so whatever a post, DM or button
  does can also be done and heard of on Kith.town (the Inbox, the campaign's tabs, email
  for whoever turned it on). No server is not a failure: skip the post, don't throw or
  retry. No wording may say a campaign needs one. `test/gm-without-discord.test.ts`.
- **Sign-in with Discord asks for `identify` only**; never request `guilds`.
  Who may run a circle is `canAct` (`src/hub/visibility.ts`) and nothing else: its GM,
  the owner, and a campaign's GMs for that campaign. Kith has two roles, GM and player
  (Jrvs, Dec 16): no organiser list and no server role grant anything. Beside it, only
  the person an ask was sent to (a poll's opener) may answer that one ask.
- **People ask to join, or are invited** (Jrvs, Dec 22). An ask (`join_requests`,
  `src/campaigns/join-requests.ts`) gives nothing until whoever runs the campaign lets
  them in: `answerAsk`, the one way, from the Inbox, the Party tab or the DM. An invite
  link needs no approval. The answer is told to them either way. `campaigns.accepting_signups` is the GM's one switch for asks,
  and starting a campaign leaves it alone. Nobody starts one by hand (Jrvs, Dec 24): it starts
  with its first regular session (`src/campaigns/begin.ts`). A place never waits on Discord: it is what
  arms the invite to the circle's server (`src/hub/server-invite.ts`), then, or once they
  attach a Discord or the circle connects a server. Being only curious goes in the ask's
  optional message; the `interested` signups left from before are read, never written.
- **A row knows its circle.** Every campaign, game and date poll names its
  circle when it is made (`test/circle-inserts.test.ts` holds it), and reads only its own
  circle's settings: `circleOf(row)`, `targetCircle(target)`. A view with no row reads
  `HOME_CIRCLE`. One circle's GM never acts on another's games (`canAct`), and on
  the hub, which lists every circle's tables, never see another's hidden ones
  (`canSee(..., circleId)`). Anybody may start a circle, and a first campaign makes one unasked (`src/circles/own.ts`); its server is connected only by
  adding the bot, and learned from Discord's code exchange (`src/circles/connect.ts`).
- **The command surface is seven commands**, registered globally: each is about the person
  asking, never the server. Administration belongs in the dashboard. If a new
  command seems necessary, that is a sign the dashboard needs a page. The fifth,
  `/campaign`, posts a campaign's card for the channel (Jrvs, Dec 16). `/stop-sign` and `/x-card`
  are the stop sign from Discord, one tool under both names (Jrvs, Dec 23).
- **Kith runs campaigns only (one-shots included).** Game days are retired: their D1
  tables and columns stay, but no code reads or writes them, and an old game-day or
  board-game address redirects rather than 404s. Signups attach to a campaign at
  formation, never to an individual session (a CHECK constraint).
- **Old public addresses keep working** (Jrvs). Every game URL already shared
  (`/games/<slug>`, `/games/<slug>/<page>`, `/table/<kind>/<id>[/<slug>]`,
  `/join/<kind>/<id>`, `/ics/...` feeds) still answers, or redirects to its new address.
  Never let one 404 when the site's routes change.
- **Once a campaign has a roster, attendance is unanimous.** Silence is in, and one
  `out` from a roster member puts the evening on hold. Kith then DMs the GM, and
  nothing reaches the table until the GM picks: call it off, or find another date
  (a date poll). Kith never cancels on its own. `src/sessions/gm-call.ts`. A quorum is what a table still being *found* is measured by: a
  forming campaign. `campaigns.quorum` is the opt-out and the only one,
  and which rule applies is derived in `src/attendance/quorum.ts` rather than stored.
  Nothing else may decide it a second way.
- **Admin goes by DM; players read the channel.** Anything only whoever runs a game acts
  on (the can't-make-it call, letting somebody in, the register and recap, a stop sign
  or suggestion for them) is DMed to that person: the campaign's GM, or the admin in Settings (`src/discord/admin-dm.ts`). The bot DMs a player
  only with something that is theirs alone: a survey their GM sent them (`src/surveys/`, private,
  read only by whoever runs the table, never in a channel or on a public page), and, when
  the table's GM turned player DMs on (in its Settings), a pointer to its day-of post, a
  date poll or a recap (`src/attendance/player-dm.ts`). Never a test table's, and never to a
  player who turned bot DMs off on Account (`users.bot_dms`). Closed
  DMs fall back to the approvals channel or the thread (a player's, to their Inbox), never in front of the table. Kith's own
  trouble (a job that keeps failing) goes to #alerts, `ALERTS_CHANNEL_ID`, naming no campaign
  (`tellKithOnce`, `src/obs/tell-admin.ts`).
- **Kith writes to nobody's calendar.** People subscribe to its feeds (`src/ics/`), whose ids never change.
- **Test games never reach prod.** A campaign or game marked `staging` posts only to the
  Staging channels, stays off server-wide events, and is organisers-only on the
  site. Every read of the scheduling channel goes through `src/projection/staging.ts`.
  Everything made in a test circle (`circles.staging`, never Kith's own) is a test; its
  scheduling channel is a test server's, so a test there may fall back to it.
- **No needless scrolling** (Jrvs): a page scrolls only when its content demands it. On a short page
  the footer sits at the foot of the screen (`#root` is a screen-tall column), in the flow, never fixed.
- Every component id goes through `src/discord/custom-id.ts` (the kit's `customIds`), and a new
  action joins its `ACTIONS`. Unknown ids must degrade to the retired-post response, never to
  "interaction failed". The request check and command registration are the kit's too
  (`@kithtown/bot/verify`, `@kithtown/bot/deploy-commands`).

## Shape

One Worker, four entry points: HTTP (interactions + site and /api/v1 + ICS), a queue consumer
(outbound projection), cron (the clock), and `KithGateway` (`src/gateway/`), the
service binding the sister sites call `/v1` through. The gateway takes
reads and a player's own answers only (`src/api/doors.ts`), plus one write a site makes as
a GM: the Kith side of a campaign made on that site (`POST /v1/site-campaigns`,
`src/site-campaigns.ts`: a new table, or one that GM picks from those they run); running a table stays on kith.town. Time-based work lives in the D1 `jobs` table,
not in a queue, so it can be inspected and re-run.

Domain tables arrive with the change that uses them: don't add schema ahead of it.

## Build & validation

Bun runs everything, from this directory (`bun install` runs at the repo root).
Its checks use the built kit, so run `bun run build` at the repo root once first. CI runs them all
as the root's `kith` gate, and the browser specs as `kith-e2e`.

```bash
bun install          # at the repo root
bun run dev          # the Worker on cf dev
bun run dev:web      # the site (web/)
bun run typecheck    # Worker and web
bunx vitest run test/<file>   # the tests you touched
bun run test         # all of them (builds the site first): CI's job
```

## Shipping

- Ruleset: factory:repo-ruleset (this block wins where it differs)
- Merge: pr, as the repo root's `AGENTS.md` says
- Deploy: staging on merge, production by hand. A green main commit deploys to staging.kith.town when anything since its last deploy there touches Kith (`.github/workflows/deploy-kith.yml`); Run workflow on main sends the commit staging runs to kith.town, tagged `kith-vYYYY.MM.DD[.N]` as a GitHub release
- Always a PR: everything, including `.github/`
- Before pushing: the repo root's `AGENTS.md`, "Before you push"
- Biome lints and formats `apps/kith` with the repo's style (`bun run format` at the root); it skips `drizzle/` (drizzle-kit writes it)
- Red main: notify-red.yml alerts the channel in `SLACK_ALERTS_WEBHOOK_URL` (kept in the kith-town-ci 1Password Environment); fix or revert before landing anything else
