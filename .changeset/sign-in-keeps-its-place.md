---
'@kithtown/worker': minor
'@kithtown/core': minor
'@kithtown/ui': patch
'kithtown': minor
---

Signing in and out across sites.

- `kithSignOutHref(site, to)` (`kithtown/kith/core`): where a site that signs in through Kith.town sends the browser after signing a player out, so the Kith.town session its Discord or Google sign-in opened ends too. Go there with `location.assign` once `signOutHere` answers `signed-out`.
- The emailed confirm and reset links carry the page the visitor was on, so an invite survives making an account.
- `HandOffConfig.siteNames`: an email a sibling asked for names that sibling first.
- `HandOffConfig.usernameOf`: a `claimWaiting` site hands over what was made ahead for a player on their first visit, without a second Discord sign-in.
- "Continue with Discord" and "Continue with Google" work even where an unconfirmed sign-up is still open on the central site.
