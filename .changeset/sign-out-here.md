---
'@kithtown/ui': minor
---

`signOutHere()` (`@kithtown/ui/sign-out`): signing out of a site that keeps a player's work in the browser. It sends what is still waiting, warns about anything the account does not have, ends the session, then removes this browser's copy. `confirmDialog()` now answers no when the page removes its dialog unanswered, instead of never answering.
