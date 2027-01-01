# Kith's words

What people write about a campaign on kith.town (its
tagline, pitch and art) is kept in
D1's `words` table, and every file those words name is kept in the R2 bucket
`kith-emdash-media`, bound to the Worker as `MEDIA` and served at
`/media/<key>`.

They used to be written in EmDash (kith-cms, admin.kith.town). EmDash was
retired in phase 11: its published entries were imported into `words` on
12 December 2026, and the bucket it wrote to is Kith's now. Its code is gone
from this repo.

## The shape

One row per campaign: `collection` is `games`, `slug` is the campaign's id, and `data` holds what its
page says about it, each a plain string: `tagline`, `system`, `pitch` (Markdown), `hero`, `cover` (its
crest) and `sound` (each `/media/<key>` or an https link). A field missing, null or empty says nothing.
`src/cms/game-words.ts` is the only reader and the only writer. Migration 0086 turned the last imported
entries into this shape.

The rule of thumb: if a rule reads it (attendance, quorum, who sees a table), it is a state table. If a
person writes it about their campaign, it is `words`. A campaign's links are in `links`
(`src/hub/knowledge.ts`).

**The site's own copy is neither.** The front page's and the games hub's
words are code, in `src/site-copy.ts`. A change to them is a pull request. They were `sections` entries imported from
EmDash until 13 December 2026, when they moved into the code word for word;
the old `sections` rows are still in D1, and nothing reads them.

**A table's words are written in the dashboard.** A new campaign gets its D1
row when it is created, and no `words` entry: its page shows D1's name until somebody saves them in its Settings.

**A character belongs to a seat.** A player writes their own on the campaign's page; it is kept on
their roster row (`campaign_members.character_*`, `src/hub/characters.ts`). In a campaign linked to a
game site, that site is asked whom each player plays every time one is shown
(`src/sites/characters.ts`); its answer wins, and Kith keeps it only once the campaign is over.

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
sound) is edited in its Settings, `/campaigns/<id>/settings`, by whoever
may act on the campaign (`canAct`: its GMs and whoever runs its circle). It writes the entry above.
Uploads go to the `MEDIA` bucket under a fresh key, through `POST /api/v1/campaigns/<id>/media`. Every
save is in the audit log as `campaign.words`, every upload as `campaign.media`. A save sets only the
fields it changes, so two people saving different fields at once both stand. An upload that is never
saved, or an image replaced later, stays in the bucket: keys are never reused, and nothing sweeps them
yet.

`campaigns.tagline`, `pitch`, `hero_url` and `sound_url` are older columns nothing reads.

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
