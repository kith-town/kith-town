---
'@kithtown/ui': patch
'kithtown': patch
---

Every element now passes an axe scan (WCAG 2.2 AA) in every theme, by day and by night. What it fixed: Lantern's light ember and danger red, Sage's light accent, success and warning, and the unthemed subtle ink are a shade darker, so small text in them reads; an away `st-seat` is dimmed by quieter ink instead of see-through text; `st-search`'s "No matches" is a disabled option, so its list is never an empty listbox; and `st-sign-in`'s links under the form are tall enough to press.
