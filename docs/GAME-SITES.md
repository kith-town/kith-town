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

1. Sign in with Kith: `handOff` in its sign-in configuration (`kithtown/worker/auth`).
2. The `KITH` binding.
3. A `KithSite` class that implements the kit's `KithSite`: `account`, `campaign`, `link`,
   `characters` and `stopped`.
4. A `KeptCampaigns`: how it stores its linked campaigns. `linkOnKith`, `changeOnKith` and
   `checkKithCopies` do the rest, and `kithPicks` and `pickOnKith` start a campaign.
