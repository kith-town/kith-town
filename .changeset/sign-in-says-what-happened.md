---
"@kithtown/ui": patch
"@kithtown/worker": patch
"kithtown": patch
---

Sign-in says what happened when something goes wrong. A sign-in button whose hand-back breaks is marked failed (`failedMark`) even where the site has its own sign-in page. A reset that landed but could not sign in says the password is changed. Discord, Google, the relay and the form's own request have time limits. A sign-up whose email cannot be sent says so, within the relay's limit, and can be tried again; an account confirmed meanwhile is kept. An email slow to send is never sent twice: it counts as on its way and goes on past the answer. A relayed sign-in, sign-up or reset finishes even when the site stops waiting (`relay`'s `ctx`). Twenty sign-ups an hour from one address, up from five. A session that cannot be renewed still signs in. The feedback sweep reports why GitHub refuses, and any note it deletes unfiled.
