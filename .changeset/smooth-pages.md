---
'kithtown': minor
---

One page to the next with nothing blank between them: `kithtown/ui/page-change.css` fades the page left off the new one, and `kithtown/ui/page-change` holds it until an app's page is whole. Speculation rules take `prefetchOnly`, for an app's pages: fetched ahead, never drawn before the click. A page drawn ahead of a click counts as a view only once it is opened.
