---
'@kithtown/worker': minor
---

Signing out of a game site leaves the central site signed in, and nobody is walked back in on it: after a sign-out, a link from the central site lands signed out, and the Sign in button opens the site's own sign-in page (`ownSignIn`) to choose an account. "Continue with Discord" and "with Google" there now ask the provider who, even with a session open on the central site.
