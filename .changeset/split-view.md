---
'@kithtown/ui': minor
---

The split view: `halves` on `st-sheet` and `st-campaign` draws them in two halves, with the pages in the header. A sheet's `stats` or a campaign's `rail` becomes a side half that stays in view beside the page, and stacks above the pages on a phone. The side half is dark unless a site sets `--st-side-ground`, `--st-side-ink` and their like, and `--st-side` sets its width. `st-campaign` also takes an `actions` slot. Off by default: a site that doesn't set `halves` sees no change.
