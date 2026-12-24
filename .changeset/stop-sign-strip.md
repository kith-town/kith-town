---
'@kithtown/ui': minor
'@kithtown/client': patch
'kithtown': minor
---

- `<st-stop-sign strip>`: on a phone or tablet the stop sign stands in a solid strip along the window's foot instead of floating over the page. `--st-stop-strip` sets its height, `--st-stop-strip-ground` and `--st-stop-strip-line` its colours, and a `tools` slot holds what a site puts at its right end. Without `strip` nothing changes.
- `<st-account-menu>` closes when the keyboard moves on past it.
- `<st-dialog>` no longer closes on the second press of a double press on what opened it, nor does that press answer `<st-confirm>`.
- `<st-segmented>` shows which option is picked in Windows high contrast.
- The React, Svelte and Astro `Button` takes `expanded`, for a button that shows and hides something.
- The API document says a player who left "deactivated" their account, as Kith.town now does.
