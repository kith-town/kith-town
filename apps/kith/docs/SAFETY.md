# The stop sign and the suggestion box

A campaign's safety tools are on its Safety tab (`/games/<slug>/safety`,
`web/src/pages/SafetyTab.tsx`), for the people in it: lines and veils, what the stop
sign does, its codes of conduct and the suggestion box. Its game site has the same tab
over the same list (`<st-safety>`), so a change on either shows on the other within a
minute. The suggestion box is for anybody signed in who can see that game. Every page of a campaign has the stop sign, for the people
in it and anybody with its role in Discord (`src/hub/role-holder.ts`), on
Kith.town's roster or not. The code is `src/hub/safety.ts` and `src/hub/stop-now.ts`.
Somebody taken off the roster keeps theirs until their role is taken off in Discord.
The role opens no page: a campaign only its roster can open stays closed to somebody
with the role alone, who may see its stop sign there and nothing else of it.

Safety tools here are other people's ideas in our own words: wherever a page uses
one, it credits who made it, with a link, from `src/safety-credits.ts`. About's
"Special thanks to" lists them all, and How to use's "Play it safe" says how each
one works on Kith.town. Never paste in a tool's own text.

## The stop sign

A safety tool, like the X-card, and one for every site: Kith.town keeps it, and
Duality.town and SalvageUnion.io show and press the same one. It is a red round
button floating at the lower left (`<st-stop-sign>`), and while it is up every
open page of the campaign shows the pause (`<st-stop-notice>`). Pressing it asks
once ("Press the stop sign?"), then:

1. writes a `stop_signs` row (who, which game, when), which is up until
   `lifted_at` is set;
2. posts a short alert, with no name, in the campaign's own Discord channel. A
   campaign with none is told on its pages alone; a board game uses the
   scheduling channel. A test game's goes to the Staging channel, by the usual
   rule in `src/projection/staging.ts`. Somebody else pressing within two minutes
   posts no second alert;
3. tells the campaign's GM who it was: in their Inbox always, by DM when the bot
   can reach them, and by email at the confirmed address they sign in with, if
   they have one, email reminders on or off. When neither reaches them, somebody
   else who runs the circle is emailed, without the name;
4. tells each game site (`KithSite.stopped`): every press that is up, whole, with
   a rising `rev`, so a late or repeated call does no harm. A site is asked first whether
   the campaign is linked there (`KithSite.linked`): one it isn't hears nothing of who. A site that doesn't
   answer is asked again every minute from `site_stops`. It answers with any
   press taken down there, which Kith.town takes down too.

It comes down (`POST /v1/homes/<slug>/stop/lift`) by the campaign's GM (or the
circle's owner), or by whoever pressed it until somebody else has too. The channel
that heard the alert hears once that it is over. Only the GM's own answer names
who pressed, and their page shows the name only when they ask.

**Only the campaign's GM learns who pressed it** (Jrvs, 2026-12-22). A circle's
GM or admin who isn't that campaign's GM sees the press in their Inbox, and is
told where the game has no GM, always without a name. Where a campaign has
several GMs, the first is the one told, or the next if the first pressed it. The
row keeps who that was (`gm_user_id`), so somebody made GM later sees earlier
presses without a name too. Who
pressed it stays on the row, for the GM's Inbox and that person's own data export.

Two taps by the same person on the same game within 30 seconds are one
press. Whatever doesn't go out straight away is retried by the
`stop-sign.deliver` job: the Discord alert for half an hour (after that the
evening has moved on, and a late alert alarms more than it helps), the email
for a day. An alert Discord never confirmed (a timeout, a 5xx) is
not sent again, because a second alert is worse than a missing confirmation.
The GM's Inbox lists every press for two weeks, with whether the alert and the
email went.

### From Discord

`/stop-sign` and `/x-card` on Kith.town's bot are the same press, by either name
(`src/commands/stop-sign.ts`), for the people in the campaign, in any server the bot is
in and in a DM with it, and for anybody with its Discord role, in its server (Discord says
nothing of roles in a DM). It takes the campaign named,
else the channel's, else their only one, and otherwise asks which. Typing it is the
asking once, so it goes up straight away. The answer is theirs alone to see, and has a
button to take it down. Discord gives an answer three seconds; a slower press goes on
without it, and the answer says as much as is known: that it is up with its alert on the
way, or that it may not be up yet. Typed again while theirs is up, it only says so.

### Setting up the email

The email goes through Cloudflare Email (the `send_email` binding in
`cloudflare.config.ts`), for which kith.town is set up. No address is configured: it
goes to the GM's own.

The mail comes from `kith@kith.town` (override with the `EMAIL_FROM` var).

## Lines and veils

A campaign's Safety tab keeps one list of what stays out of the story (lines) or out of
view (veils), for the people in it and nobody else (`src/hub/lines.ts`). Anybody
in it adds to it at any time. A row has no author and no time, the table is
`WITHOUT ROWID`, and the list is sorted by its words, so nothing says who added
one or which is newest. Every new one, a GM's own included, sends the GM a note through
the suggestion box, with no name, no words and only the day. Its GM changes one or
takes it off, or its circle's owner if they are in it. All of that works from the
campaign's game site too (`SITE_SAFETY` in `src/api/doors.ts`). A circle's owner who isn't
in the campaign can't read it, unless it has no GM of its own, and an API token never can.

## The suggestion box

A note for the organiser, with a name or without one. It asks for a star and a
wish (Stars and Wishes, by Lu Quade). Nothing goes to Discord.
The console lists them under **Suggestion box**, where each can be marked read.

Anonymous means it: the row has no author, there is no audit entry, nothing is
logged, and only the day is kept rather than the time, so a small table can't
work out who wrote it from when it arrived. The table is `WITHOUT ROWID`, so
not even SQLite's hidden row number records the order suggestions came in, and
the console breaks same-day ties by the random id.
