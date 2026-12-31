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
| `accountId`, `discordId`, `attachedDiscord` | Kith's names for that person. The site finds its own account by them (`accountsOfKith`) and never sends its own account ids |
| `kith-viewer` | Who a site is asking as: a Discord id, or `account:<Kith account>` |

## Adding a site

On Kith.town (`apps/kith`):

1. An entry in `src/game-sites.ts`. Sign-in, links, pages and the database read it from there.
2. Its binding, in `cloudflare.config.ts` and `src/env.ts`.
3. Where its weekly numbers are, in `src/obs/weekly-usage.ts` (a type error until it is there).

On the site, whose addresses are `/auth/hand-off/`, `/campaigns/…` and `/account/`:

`bun create kithtown <domain> --kith` writes all of this for a new site, over the smallest tables a
campaign can have. A site that exists already adds:

1. Sign in with Kith: `handOff` in its sign-in configuration (`kithtown/worker/auth`), and
   `HAND_OFF_TIE_SQL` in a migration.
2. The `KITH` binding.
3. `KITH_CAMPAIGNS_SQL` in a migration: the kit's own tables for what Kith keeps, the same on every
   site.
4. A `CampaignSite`: the site's own campaigns, in a dozen short functions (read one, find one, make
   one, write Kith's copy into one, hand one over, hide one, who plays whom). `kithCampaigns(site)`
   does the rest, and every route goes through it.
5. A `KithSite` entrypoint. `kithCampaigns(site).calls(props, accountPage)` answers `account`,
   `campaign`, `link` and `characters`; `stopped` is the site's, as its rooms are.
6. `kithCampaigns(site).check()` once a night.
7. The pages, from `kithtown/kith/ui`: `<st-link-dialog>` before a campaign is started,
   `<st-kith-tab>` on one, and `<st-hand-over>` for its GM.

## What is the same everywhere

- **Starting one** (`start`, then `link`): the GM links their account once, and may pick a campaign
  they run on Kith already. None starts while Kith is away.
- **Changing one** (`change`): on Kith first, and on the site by the copy it answers with. Kith away,
  nothing changes.
- **Handing one over** (`handOver`): its GM picks one of its players, and plays in it from then on.
- **An account that is deleted** (`giveUp`): each campaign it runs goes to the first player who can
  take it.
- **A Discord channel** (`CampaignSite.channels`) may be shared by campaigns, so a site keeps it by
  channel and campaign. In a shared one, a bot's posts name their campaign (`game` in
  `kithtown/bot/relay`), and a command is for the campaign the person is in, or asks which.
- **A Discord role** is one campaign's. Kith refuses one another campaign has.
