---
'@kithtown/worker': major
'@kithtown/client': patch
---

The feedback desk emails notes instead of filing public GitHub issues.

`feedbackDesk({ repo, userAgent, sources })` is now `feedbackDesk({ to, name, sources })`: `to` is the site's own address (`feedback@…`), which notes also come from unless `from` says otherwise. `desk.sweep(db, token, fetch, now)` is now `desk.sweep(db, env.EMAIL, { now, staging })`, with `EMAIL: bindings.sendEmail({})` on the Worker and the domain onboarded to Cloudflare Email Sending. `issueFor` is now `mailFor`, and a sweep's `filed` is `sent`. The table is unchanged. Drop the `GITHUB_FEEDBACK_TOKEN` secret.
