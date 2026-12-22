---
'create-kithtown': minor
---

A new site starts laid out like Duality.town and SalvageUnion.io: a workspace with the site and its Worker (`apps/web`, with Discord sign-in and accounts in D1), a Discord bot on its own Worker (`apps/discord-bot`, on `kithtown/bot`, with `/rule` and `/roll`), the game's data as a package both read (`packages/reference`), and deploys through `deployPreset`. It gains the `workers`, `migrations`, `observability` and reference gates, and `/api/info.json` from its game config.

It also gets the `bunfig.toml` the packed tarball had been leaving out, with its three-day install hold.
