---
'@kithtown/astro': minor
'@kithtown/core': minor
'@kithtown/ui': major
kithtown: major
---

More of what the three sites each kept a copy of, or asked for in their design audits.

**To change in a site**

- `<st-month>` on a phone draws a day as one button with a dot per session, and no longer the children themselves: listen for `st-pick` and list that day. A week starts on the day the reader's locale does unless `week-start` says.
- `<st-campaign-card>` says "Signing up" only for a campaign the reader could join, then Forming, Running, On a break or Concluded; "GM:", "Full" and "Next session" replace "Run by", "Table full" and "Next game". `state` takes `HIATUS`.
- The Stop Sign's question and the link window close with "Cancel".
- Lantern's page, cards and lines stand further apart in both modes, with one orange in light.

**New**

- `<st-menu>` (a row's other actions behind "More"), `<st-band>` (one sentence and a button across the page), `<st-save-bar>` (Save with what became of it beside it), `<st-campaign-row>` (a campaign you are in, as a row).
- `<st-data-table>`: `label` or its caption names it, and `cards` draws rows as cards on a phone. `<st-inbox-item quiet>`, its date always at the end of its line. `<st-state line>` for an empty section. `<st-search>`: `starters` before anything is typed, and a `description` on a result. `gone` and `kept` lines on `confirmDialog()`.
- A notice closed from the keyboard, or its Undo, gives focus back to what raised it.
- `kithtown/ui/held` with `held.css`, and `useHeldWhile` in `kithtown/ui/react/held`: a page's parts land together, four seconds at most, with ghosts in their room until then.
- `kithtown/ui/arrive`, `kithtown/ui/stepper`, `kithtown/ui/roving`, `kithtown/ui/stuck`, and `pressable` in `kithtown/ui/focus`.
- `kithtown/core`: `sessionDay`, `sessionHour`, `sessionWhen`, `localDay`, and a list's filter (`readListFilter`, `writeListFilter`, `hasPicked`, `holdsWords`).
- `kithtown/astro`: `readChangelogWeeks` also gives `items` as data, and every change log leaves out a change that was taken back. `refuse.head.unique` refuses two pages with one title or description.
