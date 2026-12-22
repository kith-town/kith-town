---
'create-kithtown': patch
---

A new site overrides `parse5` to 8.1.1, past the denial of service in 7.x (GHSA-wp8c-jm64-5g84) that `@lit-labs/ssr` still asks for.
