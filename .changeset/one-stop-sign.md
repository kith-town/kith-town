---
'@kithtown/ui': minor
'@kithtown/client': minor
'@kithtown/worker': minor
'@kithtown/bot': minor
'kithtown': minor
---

One stop sign for every site, kept by Kith.town. `<st-stop-sign>` is the red round button floating at the lower left of a campaign's pages (`games` where a page is about more than one; `--st-stop-sign-lift` raises it over a bar at the foot), and `<st-stop-notice>` is the pause while it is up, with who pressed it shown to the GM alone, when they ask. `client.stop(slug, id?)` now reaches Kith.town, which refused every press sent through a site's gateway; `client.stopSign(slug)` reads the sign and `client.resume(slug, ids?)` takes it down. `kithtown/kith/worker` gains the rules a site's room keeps its copy by (`pressStop`, `liftStop`, `stopSeen`, `hearKithStop`), `tellStop`, `resumeKithStop`, and `KithSite.linked` and `KithSite.stopped`, which Kith.town calls whenever a campaign's sign goes up or comes down. `kithtown/bot/stop-sign` adds `stopResumedContent`.
