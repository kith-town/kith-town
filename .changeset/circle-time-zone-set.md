---
"@kithtown/client": minor
"kithtown": minor
---

`/v1`'s `Circle` says whether its time zone was chosen (`timezoneSet`), `POST /circles` takes a `timezone`, and `PUT /circles/{id}/settings/{key}` takes `onlyIfUnset`. A circle made without one keeps the default until its owner next uses Kith.town in a browser.
