---
"kithtown": minor
"create-kithtown": minor
---

A game site joins Kith.town one way. `kithCampaigns(site)` in `kithtown/kith/worker` keeps a site's campaigns there: it starts, links, changes, hands over, hides and lets go of one, takes Kith.town's copies, binds its Discord channel, answers the `KithSite` calls and checks them nightly, over the tables of `KITH_CAMPAIGNS_SQL`. A site brings a `CampaignSite`, what is its own. `<st-hand-over>` (`kithtown/kith/ui/hand-over`) lets a GM hand a campaign to one of its players. `bun create kithtown <domain> --kith` writes a site that is connected already. The `observability` gate reads past an Astro `<script />` that closes itself.
