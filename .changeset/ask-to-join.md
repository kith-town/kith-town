---
"@kithtown/client": minor
---

People ask to join a campaign and whoever runs it answers. `PUT /v1/campaigns/{id}/signup` answers `asked`, a listing's `mine` may be `asked` or `declined`, and `open` follows the campaign's own switch (`acceptingSignups` on its plan and roster). The Inbox has the kinds `ask`, `place` and `server-invite`, (whose `place` may be `declined` or `left-out`), answered with `PUT /v1/asks/{id}` and `POST /v1/asks/{id}/seen`. The server door (`/v1/door/{id}`, `/v1/circles/{id}/door`) is gone, and a listing's `held` is always false.
