---
'@kithtown/client': minor
'@kithtown/worker': minor
'@kithtown/ui': minor
---

The Kith.town section on a game site says how the next session really stands: "On now", locked in, on hold, or called off, that silence counts as In where it does, and why there is nothing to show (`waiting`). `managedTable` never offers a called-off session as the next one, sends the campaign's GM (its new `gm`) to the page where they schedule, and reads Kith.town once instead of twice; `readManagedTable` and `readKithTable` also say whether Kith.town refused or is away. The read is now `GET /campaigns/{id}/table`: a site that watched for a 404 on `/campaigns/{id}` to learn that somebody has no seat asks `readKithTable` for `'refused'` instead.
