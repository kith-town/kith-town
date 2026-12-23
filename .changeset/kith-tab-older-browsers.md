---
'@kithtown/ui': patch
---

`<st-campaign-card variant="member">` keeps its colours in a browser without `light-dark()` (Safari before 17.5, Chrome before 123): it is dark there, as it was before it followed the page's mode.
