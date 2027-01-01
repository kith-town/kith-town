---
'kithtown': major
---

One Kith.town connection for every game site, and nothing in the kit that no site uses.

**A site's campaigns go through `kithCampaigns(site)`** (`kithtown/kith/worker`), which now does all of it: joining, leaving, renaming, invites, taking a player off, deleting, a campaign's Kith.town side, safety tools and wiki, and an account that goes. It takes whoever asks as `{ accountId, discordId, name }` (sign-in's identity) and throws one error, `CampaignRefusal`, with words for the reader that a site may replace (`CampaignSite.words`). `answerCampaigns` answers the same over HTTP, and `kithEntrypoint` is the class a site's `KithSite` extends. `stopsInD1` keeps the stop sign on a site with no live rooms, over the new `KITH_STOPS_SQL` table.

A `CampaignSite` needs four more functions, `rename`, `unseat` and `end` for a campaign Kith.town doesn't keep, and `stops`. New and optional: `runner`, `words`, `unnamed`, `invites` (whose `seat` is told the site's own code they followed, or null for Kith.town's), `stillNaming`, `waitUntil`.

| Gone | Instead |
| --- | --- |
| `siteGateway`, `kithTableOf`, `readKithTable` | `kithCampaigns(site).side` |
| `answerKithSession` | `.answer` |
| `kithSafety`, `safetyChangeOf` | `.safety` |
| `answerKithWiki` | `.wiki` |
| `change`, `cameOff`, `settle`, `personOn`, `forget`, `ofInvite` on `kithCampaigns` | `.join`, `.leave`, `.remove`, `.rename`, `.newInvite`, `.end`, `.invited` |
| `kithPicks`, `pickOnKith`, `kithCampaignName`, `linkKithTable` | `.look`, `.start`, `.startWith`, `.link` |
| `forgetKithCharacters` | `.forgetCharacters` |
| `kithSiteAnswer`, `fromKith`, `stoppedOf`, `charactersOf`, `campaignCopyOf`, `linkAskOf` | `kithEntrypoint` |
| `accountsOfKith`, `accountForKith`, `personOnCopy` | Nothing: the kit finds the accounts |
| `KithRefusal`, `KithStartRefusal`, `ProvisionRefusal` | `CampaignRefusal` |
| `streamCharacter`, `StreamCharacter` and the `STREAM_…` limits (`kithtown/core`) | The site's own. `vellumUrl` takes any character as an object |
| `<st-edit-name>`, `<st-first-steps>`, `<st-campaign-people>` (`kithtown/ui/edit-name`, `kithtown/ui/first-steps`, `kithtown/kith/ui/people`) | Nothing: no site showed them |
| `sharesSql` and the share helpers (`kithtown/worker/backup`) | Nothing: no site used them |
| `accountForPerson`, `accountIdOfPerson`, `isDiscordId`, `refreshProfile` (`kithtown/worker/auth`) | Nothing: sign-in keeps them to itself |
| `textFloor` (`kithtown/gates`), `branchOf`, `commitOf`, `onlyOn` (`kithtown/gates/workers-builds`) | Nothing: no site used them |
| `kithCampaignId` (`kithtown/client`), `searchWordStem` (`kithtown/core`), `RELAY_POST_ALERT_PATH` (`kithtown/bot/relay`) | Nothing: no site used them |

**A game site's name is plain text in the published contract** (`kithtown/client`), so a new site needs no kit release.

**`bun create kithtown`** writes a site with staging (a green `main` goes there, and production ships by hand), the live sites' watch jobs (a nightly run, a check that the live site answers, an alert when `main` goes red), and, with `--kith`, campaign routes that are the kit's and a stop sign on the campaign's page. Every kit change now makes two new sites, installs them and runs their gates.
