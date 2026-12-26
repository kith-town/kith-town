# Kith's words

Every word people write about their own tables on kith.town (a game's name,
tagline, pitch and art, characters and links) is kept in
D1's `words` table, and every file those words name is kept in the R2 bucket
`kith-emdash-media`, bound to the Worker as `MEDIA` and served at
`/media/<key>`.

They used to be written in EmDash (kith-cms, admin.kith.town). EmDash was
retired in phase 11: its published entries were imported into `words` on
12 December 2026, and the bucket it wrote to is Kith's now. Its code is gone
from this repo.

## The shape

One row per entry: its `collection` (`games`, `characters`, `links`), its `slug`, its circle, its `position` in the
collection, and its fields in `data`, kept as EmDash shaped them, so
`src/cms/content.ts` reads them as it always did. Media fields still name
EmDash's paths (`/_emdash/api/media/file/<key>`); `mediaUrl` turns them into
`/media/<key>`.

| `words` (words)                                  | The rest of D1 (state)                             |
| ------------------------------------------------ | -------------------------------------------------- |
| Games: name, category, system, tagline, summary, pitch, hero, cover, sound | Campaigns as things that are scheduled: cadence, quorum, capacity, Discord channel and role |
| Characters: name, sheet link, game, player       | Rosters: who is on a table, and as what role        |
| Links, with who may see them                     | Sessions, attendance, signups, polls               |
|                                                  | Users, feeds, settings, the audit log, jobs        |

The rule of thumb: if a rule reads it (attendance, quorum, who sees a table),
it is a state table. If a person writes it about their table, it is `words`.

**The site's own copy is neither.** The front page's and the games hub's
words are code, in `src/site-copy.ts` (served at `/api/v1/copy` and imported
by the site). A change to them is a pull request. They were `sections` entries imported from
EmDash until 13 December 2026, when they moved into the code word for word;
the old `sections` rows are still in D1, and nothing reads them.

**A table's words are written in the dashboard.** A new campaign gets its D1
row when it is created, and no `words` entry: its page shows D1's name until somebody saves them in its Settings.

**A character belongs to a game and a player.** `game` is the game's slug and
`player` is the player's Discord username or user id. A player can write
their own character on the game's home base; that is kept on their roster row
(`campaign_members.character_*`) and wins over a `words` entry for the same
player (`src/hub/characters.ts`). In a campaign linked to a game site, that site
is asked whom each player plays every time one is shown (`src/site-characters.ts`);
its answer wins over both, and Kith keeps it only once the campaign is over.

**Where Kith reads it** (`src/cms/`): a campaign's tagline, pitch, hero,
sound, system and logo (`src/hub/listings.ts`); a game's summary and cover
(`src/hub/catalog.ts`); characters and sheet links on rosters
(`src/hub/home-base.ts`); a campaign's links (`src/hub/knowledge.ts`);
media at `/media/<key>`. A campaign's links kept in the older
`links` table are listed after the ones in `words`. A session's
episode name stays on the session row (`sessions.title`).
Reads are cached for 30 seconds per isolate (`CMS_TTL_MS`), so a change made
in D1 by hand shows within that.

**Codes of conduct are the people's.** There is no site-wide one (Jrvs, 23
December 2026). A person's own is in `person_conduct`, written on Account (`/account#conduct`) and shown
on every campaign they GM; a campaign's own is in `campaign_conduct`, written on
its Settings. Neither is in `words`: one belongs to a person, not a circle.
`src/hub/conduct.ts`.

**The wiki is its own tables.** A campaign's pages about its characters, NPCs,
places, items and lore are in `wiki_pages`, and every save of one in
`wiki_edits` (`src/db/wiki-tables.ts`), not in `words`: a save has to
be checked against the one it began from, and kept. Migration 0080 copied the older
`pages` rows and `words` pages in as Lore; the originals are left in D1,
for recovery, and nothing reads them. The rules on who reads and writes what are
in `src/hub/wiki.ts` and `src/hub/wiki-pages.ts`: what a player may not see
is taken out there, never in the browser. Characters' pages follow the
party (`src/hub/wiki-characters.ts`). Pictures go to `MEDIA` like a campaign's own,
so one opens for anybody who has its address.

## Editing

A table's page (its tagline, the game it plays, its pitch, image, crest and
sound) is edited in its Settings, `/games/<id>/settings`, by whoever
may act on the campaign (`canAct`: its GMs and whoever runs its circle). It
writes the `games` entry whose slug is the campaign's id
(`src/cms/game-words.ts`): the pitch as Markdown (an imported entry's Portable
Text is read as Markdown), and each file as `/media/<key>` or an https link.
Until a table's first save, its page reads the
entry field by field, with D1's older columns (`campaigns.tagline`, `pitch`,
`hero_url`, `sound_url`) filling whatever it doesn't say, as it always has.
The first save writes what was showing into the entry and marks it
(`kith: "table"`); a marked entry is read alone, so clearing a field sticks.
The columns are left in D1, for recovery. A marked entry is never a catalog
game's card or art, though a game's id may be the same slug, and the tab
refuses to write over an entry marked `category: "board_game"`. Uploads go to the `MEDIA` bucket
under a fresh key, through `POST /api/v1/campaigns/<id>/media`. Every save is
in the audit log as `campaign.words`. A save sets only the fields it changes (the
take-over happens once, and only while the entry is unmarked), so two people
saving different fields at once both stand.
Uploads are audited as `campaign.media`. Other
isolates show it within the 30-second cache. An upload that is never saved, or
an image replaced later, stays in the bucket: keys are never reused, and
nothing sweeps them yet.

Imported characters and links have no editor yet; an urgent
fix to one is an UPDATE on `words` (keep `data`'s shape).

## kith-cms is gone

The kith-cms Worker, its D1 (`kith-emdash`) and its KV (`kith-cms-sessions`)
are deleted from the Cloudflare account, and the Kith Worker's `CMS_TOKEN`
secret with them (13 December 2026), and admin.kith.town no longer resolves.
If admin.kith.town is still listed as a hostname on the Access app that guards
admin.alxjrvs.com, remove just that hostname. The `kith-emdash-media` bucket
stays: it is Kith's `MEDIA`.

## Recovery

`bunx cf d1 time-travel restore 6d2002e5-7c34-48ee-8177-7d29422160ce --timestamp <ISO time>`
(the id is `orrey`'s) rewinds D1, words included, to any minute in the last 30 days. R2 is not covered by
that: files in `kith-emdash-media` are never overwritten (each upload had a
fresh key), so keep the bucket.
