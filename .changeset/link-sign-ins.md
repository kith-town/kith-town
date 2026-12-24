---
'@kithtown/worker': minor
'@kithtown/ui': minor
'@kithtown/core': patch
---

An account made with Discord or Google can add an email and password. `createAuth` answers `email/add/` (signed in just now: emails a link) and `password/add/` (the link's address and the chosen password), and `<st-sign-in view="add-password">` is the page the link opens (`password.pages.add`, by default `/add-password/`). A site's account page now says that Discord, Google and an email and password are linked on Kith.town.
