---
'@kithtown/worker': minor
'@kithtown/ui': minor
'kithtown': minor
---

A new password changes only the password. Resetting or changing it still signs out every browser, but Google and Discord attached to the account stay attached and still sign in to it; before, both came off and had to be attached again. One exception: a reset on an account whose address was never confirmed takes them off, since a stranger who signed up with that address may have attached them. The `taken-off` outcome is gone, so `password.pages.signIn` and `<st-sign-in cookie-prefix>` are no longer read (both are still accepted).
