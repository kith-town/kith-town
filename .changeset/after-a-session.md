---
'kithtown': minor
---

After a session: `kithCampaigns(site).played(id, { startsAt, endsAt, who })` tells Kith.town that a campaign's group has played, and Kith.town writes down a session nobody had scheduled. `ManagedTable.after` (and `after` in the sessions `/v1` answers) is the last session with what is left to do about it, and `<st-after-session>` shows it: for the GM a card to write the recap and pick the next date, for players one line.

`<st-next-step>`: over a finished character in no campaign, three ways on; over a campaign of one, its invite link.
