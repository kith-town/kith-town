---
'@kithtown/worker': minor
'kithtown': minor
---

Kith.town names people to a site by one permanent id.

- `KithPersonInput` (and so `seat`, `seated`, `account`, `adopt` and the new `ProvisionCall`) carries `accountId`, the person's Kith.town account, with `discordId` for the Discord they signed up with and `attachedDiscord` for one attached since. `kithNames`, `provisionInput`, `adoptInput` and `seatedOf` read it, beside the `discordId` and `aliases` sent until every site does. Nothing to change in a site that reads its calls with them.
