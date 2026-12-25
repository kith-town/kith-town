---
'@kithtown/client': minor
'@kithtown/ui': minor
---

A session's note from its GM ("Level up before Saturday"): `note` on an agenda entry, a session and the rows of a campaign's plan, and shown by `<st-campaign-card variant="member">` under the next session (part `note`), with nothing for a site to do. Kith.town's API: `PUT /sessions/{id}/note` writes it; `backOn` on a listing, a plan and `POST /campaigns/{id}/transition` is the day a break ends by itself, which `PUT /campaigns/{id}/back-on` changes; `GET` and `POST /campaigns/{id}/skip` call off every session in a range of dates.
