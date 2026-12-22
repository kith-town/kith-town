---
'@kithtown/ui': minor
'@kithtown/client': minor
'kithtown': minor
---

`<st-link-dialog>` (`kithtown/kith/ui/link-dialog`): what a game site asks before a player's first campaign there. It says that campaigns are kept on Kith.town, what each side keeps, and what goes if they delete their Kith.town account. Given `tables`, it also asks whether the campaign is one of the tables they already run on Kith.town; `linked` asks only that, and `away` says to wait while Kith.town isn't answering. The client's `tablesToLink()` reads those tables, and `siteCampaign` takes the picked one as `campaignId`. `<st-dialog>`'s heading is now a part (`heading`), so a site can style it.
