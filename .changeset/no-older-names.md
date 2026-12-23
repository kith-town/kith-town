---
"@kithtown/worker": minor
"kithtown": minor
---

A game site reads a person from Kith.town by `accountId`, `discordId` and `attachedDiscord` alone: `KithPersonInput` no longer has `aliases`, which Kith.town stopped sending. `ProvisionInput.aliases` and `AdoptInput.aliases`, their other names once read, stay.
