---
'@kithtown/client': minor
'@kithtown/worker': minor
'kithtown': minor
---

A campaign's name and GM live on Kith.town. `siteCampaignChanged` on the client sends a rename or a hand-over made on a game site, before the site changes its own copy. A `KithSite` entrypoint has one more call to answer, `renamed`: a campaign it is linked to has a new name (`renamedOf` checks what is sent). Its `seated` answers `several` when more than one game there is linked to the campaign.
