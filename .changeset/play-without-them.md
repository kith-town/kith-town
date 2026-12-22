---
'@kithtown/client': minor
'kithtown': minor
---

A session's GM can play without whoever can't make it (`POST /sessions/{id}/play`) and put a called-off one back on (`POST /sessions/{id}/restore`). Agenda rows say when a date poll is moving a session (`moving`) and when the GM already plays without you (`excused`), and a campaign's plan lists what was called off (`calledOff`).
