---
'@kithtown/client': minor
'@kithtown/worker': minor
'kithtown': minor
---

A game site's `KithSite` entrypoint has one more call to answer, `shown`: Kith.town says a campaign it is linked to is hidden with its GM's switched off account, or shown again (`shownOf` checks what is sent). `siteCampaignGone` on the client tells Kith.town that a site's campaign was deleted, so the one that stood for it goes too, or its GM is asked.
