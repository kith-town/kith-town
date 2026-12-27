---
'kithtown': minor
---

`kithtown/ui/translated`: `survivesTranslation()` keeps a React page working while the browser translates it. Without it, the first text React changes can throw `removeChild` or `insertBefore` and take the whole page down.
