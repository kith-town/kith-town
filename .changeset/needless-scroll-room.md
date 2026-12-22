---
'@kithtown/gates': minor
'kithtown': minor
---

`needlessScroll` reads what a page draws, through shadow roots, not `main`'s own children: it now finds empty height held by a nested block (a `min-height` deep in the page), a page that would fit the screen but for the room above its footer, and one that scrolls only over the foot of its footer. A last paragraph's margin is no longer a finding. `{ room }` sets the empty height allowed, or `false` for a page that fills the window by design. `ScrollState` has `mainRoom` and `footer.room` in place of `mainSlack`.
