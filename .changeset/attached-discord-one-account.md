---
'@kithtown/worker': minor
'kithtown': minor
---

A Discord attached to a Kith.town account opens that account's characters on a game site too.

- A site's own Discord sign-in (its Activity) asks the central site, over `HandOffConfig.relay`, whose attached Discord it is, and opens the account Sign in with Kith.town does. While the central site can't say, a Discord with no account of its own on the site can't sign in and is asked to try again, rather than given a second account. The account it opens has no Discord of its own, so `adminIds` does not make it an admin.
- Two people merged at the central site keep the account each had: their Discord goes on opening the one it had first, there and on the sites.
- An account made ahead (`claimWaiting`) for a player who already has one here is reported, not claimed.
- New `accountIdOfAttached` (`kithtown/worker/auth`): the account here of a Discord attached at the central site, for a site's bot, which knows a player by Discord alone.
- "Continue with Discord" still reaches an account that Discord has of its own on the site.
- `HandOffConfig.usernameOf` is asked for an attached Discord too, so a `claimWaiting` site sends the player to Discord only where something waits under that username.
