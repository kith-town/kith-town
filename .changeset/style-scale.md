---
'@kithtown/gates': minor
---

`styleScale` is a built-in gate that fails a text size outside the site's own scale and, if the site lists them, a gap or a corner too. The scale is the site's setting: `styleScale({ text: { tokens: ['--text-ui', …] }, floor, profiles })`.
