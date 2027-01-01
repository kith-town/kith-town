---
'kithtown': minor
---

`kithtown/saving`: one way to save for every site. Each change is kept as an edit, waits on the device until the account has it, counts once however often it is sent, and is merged with what other devices changed. Where two changed one value, the player is asked. `kithtown/saving/browser` keeps a list (`createSavedList`) or any queue of edits (`createQueue`), and `kithtown/saving/d1` is the Worker's side, with a log of every edit.
