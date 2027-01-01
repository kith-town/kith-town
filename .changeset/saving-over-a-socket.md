---
'kithtown': minor
---

`kithtown/saving` covers a site that saves over its own socket: `createQueue` can set a declined edit aside while later ones carry on (`declined`, `aside`), keep questions beside the waiting edits (`asksAside`) and merge games that name things by their place (`align`). `entityLog`, `takenBack` and `madeAgain` are a change log, its undo, and an edit made again on a newer copy.
