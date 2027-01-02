---
"kithtown": minor
---

Four pieces for what happens between sessions.

- `<st-hear-how>` (`kithtown/kith/ui/hear-how`) asks a player how they want to hear about sessions. `kithCampaigns` has `hearing`, and `answerCampaigns` answers `GET` and `PUT <campaign>/kith/hearing/`.
- `<st-link-dialog existing>` puts a campaign made before Kith.town on it. `kithCampaigns` has `bring`, and `answerCampaigns` answers `POST <campaign>/kith/link/`.
- `<st-roll-list>` (`kithtown/ui/roll-list`) is a campaign's rolls, by day.
- `<st-gm-edits>` (`kithtown/ui/gm-edits`) says what a GM changed on a sheet while its player was away, with `unseenGmEdits` and `sawGmEdits` in `kithtown/saving/browser`.
