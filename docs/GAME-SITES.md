# How a game site connects to Kith.town

Every game site connects the same way. Kith.town keeps who plays: a campaign's name, GM, players,
invite and channel. A site keeps the game: characters, sheets, rolls and its own copy of what Kith
has. The exact calls are in the contract ([`packages/client/openapi.json`](../packages/client/openapi.json):
its `/site-…` paths a site calls, its webhooks Kith calls), and the shared steps are in
`kithtown/kith/worker`.

## The two directions

| From | To | By |
| --- | --- | --- |
| Kith | the site's `KithSite` entrypoint | a service binding whose props say `caller: 'kith'` |
| The site | Kith's `KithGateway` | the binding `KITH`, whose props say `site: '<site>'` |

A linked campaign is changed on Kith first, from either side. Kith then sends the whole campaign
as a numbered copy, and the site takes one with a higher number than it has.

## What each id is called

| Name | Is |
| --- | --- |
| `<site>` | The site in Kith's list and its database (`salvageunion`, `duality-town`). It never changes |
| `campaignId`, or `kithCampaignId` in Kith's calls to a site | Kith's campaign |
| `siteCampaignId` | The site's campaign, as its address has it (`/campaigns/…`). Whatever other key the site's tables use stays there |
| `link` | One linking of the two. Linked again, it is another |
| `number` | Which copy of the campaign this is |
| `person` | Kith's id for somebody on a copy. A change names them by it |
| `accountId`, `discordId`, `attachedDiscord` | Kith's names for that person. The kit finds the site's own account by them, and the site never sends its own account ids |
| `kith-viewer` | Who a site is asking as: a Discord id, or `account:<Kith account>` |

## Adding a site

On Kith.town (`apps/kith`):

1. An entry in `src/game-sites.ts`, its staging address too. Sign-in, links, pages and the
   database read it from there. A site's name is plain text in the published contract, so this
   needs no kit release.
2. Its bindings, production's and staging's, in `cloudflare.config.ts` and `src/env.ts`, and in
   `test/helpers.ts` (`NO_SITES`).
3. Where its weekly numbers are, in `src/obs/weekly-usage.ts` and `scripts/usage-totals.ts` (a type
   error until they are there).
4. The words that name every site: `src/how-to.ts`.
5. Its releases and screenshots: `scripts/release.sh` and `scripts/look.ts`. The list of sites on
   the kit: `SITES` in `scripts/kit-usage.ts`, and dev.kith.town's `apps/site/src/data/family.ts`.

On the site, whose addresses are `/auth/hand-off/`, `/campaigns/…` and `/account/`:

`bun create kithtown <domain> --kith` writes all of this for a new site, over the smallest tables a
campaign can have, on kit 10.3.0, where the starter is frozen
([how to move on from there](../packages/create-kithtown/README.md#frozen-at-1030)). A site that
exists already adds:

1. Sign in with Kith: `handOff` in its sign-in configuration (`kithtown/worker/auth`), and
   `HAND_OFF_TIE_SQL` in a migration.
2. The `KITH` binding, to staging's Kith.town on staging.
3. `KITH_CAMPAIGNS_SQL` in a migration: the kit's own tables for what Kith keeps, the same on every
   site.
4. A `CampaignSite`: the site's own campaigns, in a dozen short functions (read one, find one, make
   one, write Kith's copy into one, hand one over, rename one, take somebody off one, end one, hide
   one, who plays whom). `kithCampaigns(site)` does the rest, and every route goes through it.
5. Its stop sign, `CampaignSite.stops`. `stopsInD1(sql)`, over `KITH_STOPS_SQL`'s table, for a site
   whose pages ask for it; `{ hear }` for one whose live rooms keep it and show it on every open
   screen.
6. Its routes: `answerCampaigns(request, { campaigns, path, me, show, list, edits })` answers every address
   below `path`. The site says what a campaign looks like (`show`)
   and which characters a GM edited lately (`edits`; `gmEdited` of `kithtown/saving/d1`).
7. Its `KithSite`, the class Kith's binding calls:
   `class KithSite extends kithEntrypoint(WorkerEntrypoint<Env, KithSiteProps>, env => ({ campaigns, accountPage })) {}`.
8. `kithCampaigns(site).check()` once a night.
9. The pages, from `kithtown/kith/ui`: `<st-waiting>` in the header, `<st-link-dialog>` before a campaign is started
   and, `existing`, where one isn't on Kith yet, `<st-hear-how>` for a player who has joined,
   `<st-after-session>` on a campaign's first page, `<st-next-step>` over a character in no
   campaign and a campaign of one, `<st-kith-tab>` on one, and `<st-hand-over>` for its GM; and `<st-stop-sign>`,
   `<st-stop-notice>` and `<st-roll-list>` from `kithtown/ui`.

Nothing else in `kithtown/kith/worker` is a step of its own: what a site can't do through
`kithCampaigns` belongs in it, for every site.

## What is the same everywhere

Everything here is `kithCampaigns(site)`'s. What it won't do it throws as a `CampaignRefusal`, whose
words are for the reader: the site's own where it has some (`CampaignSite.words`), else the kit's.

- **Starting one** (`look`, `start`; `startWith` and `link` where a room makes it): the GM links
  their account once, and may pick a campaign they run on Kith already. None starts while Kith is
  away.
- **Putting an older one on Kith** (`bring`): its GM presses once, and its players come with it. A GM
  whose account isn't on Kith yet is sent to sign in first (`signIn`).
- **Who is out of a session** (`out`): while one is being played (from an hour before its time until
  three after its end), its GM's site is told who said Out on Kith, so the GM may roll for them.
  Null for a campaign not on Kith: there its GM says so on the site.
- **What a group played** (`played`): a site that sees a group play tells Kith once they have
  stopped, with when and who. Kith writes down a session nobody had put on its calendar, and its GM
  is asked who came and for the recap as after any other. Play within six hours of a session on the
  calendar is that session, and one its GM said never happened isn't written again. On `away` the
  site tells it again later: the same sitting is written down once.
- **After a session** (`table.after` of its Kith side, drawn by `<st-after-session>`): for two weeks
  its GM has a card to write the recap and pick the next date, until each is done, and everybody in
  it has one line with both once they are there.
- **What waits on somebody** (`inbox`, or `GET waiting/`, drawn by `<st-waiting>`): a count in the
  header of every page, of what is in their Inbox on Kith and of their characters a GM edited. Each
  opens where it can be answered. Kith away, only the edits are counted.
- **Playing again** (`follows`): a concluded campaign's GM makes the next one on Kith, on the same
  site, and its players say yes or not this time. `side` answers `follows`, this site's key for the
  concluded one, to somebody who was in both: the site offers to bring their character along. Lines
  and veils are never copied.
- **How a player hears about sessions** (`hearing`): email, Discord or only on Kith, one answer for
  every campaign they are in. Nothing is turned on for somebody who hasn't picked.
- **Joining one** (`invited`, `join`), **leaving** (`leave`), **renaming** (`rename`), **a new invite**
  (`newInvite`), **taking a player off** (`remove`) and **deleting** (`end`): on Kith first, and on the
  site by the copy it answers with. Kith away, nothing changes. A campaign Kith doesn't keep is
  changed by the site's own functions.
- **Handing one over** (`handOver`): its GM picks one of its players, and plays in it from then on.
- **Its stop sign** (`stop`, or a site's rooms): anybody in it presses it, its GM alone is told who,
  and it holds while Kith is away.
- **An account that is deleted** (`closeAccount`): each campaign it runs goes to the player who has
  been in it longest, or is deleted with nobody to, and it leaves the rest.
- **A Discord channel** (`CampaignSite.channels`) may be shared by campaigns, so a site keeps it by
  channel and campaign. In a shared one, a bot's posts name their campaign (`game` in
  `kithtown/bot/relay`), and a command is for the campaign the person is in, or asks which.
- **A Discord role** is one campaign's. Kith refuses one another campaign has.
