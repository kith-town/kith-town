---
'@kithtown/bot': minor
'kithtown': minor
---

The bot's dice come from `@randsum/roller` 7.1 and `@randsum/discord` 0.4.3. Modifiers now apply in the order they are written, and Foundry's spellings roll too (`2d20kh1`, `4d6dl1`, `3d6x`). Arithmetic goes last: `4d6L+2` rolls, and `4d6+2L` is refused with a reply that says to put the `+2` last.
