---
'@kithtown/astro': minor
'@kithtown/bot': patch
'@kithtown/client': patch
'@kithtown/core': minor
'@kithtown/gates': minor
'@kithtown/ui': major
'create-kithtown': patch
'kithtown': major
---

What the design audits of the three sites found that belongs in the kit.

**To change in a site**

- `--st-danger` and `--st-on-danger` are now only the fill and words of a button that can't be taken back, one red (`#9c1f1f`) on every site. Red words and outlines read the new `--st-danger-ink`, which is lighter on dark by itself. A site that set `--st-danger` for words sets `--st-danger-ink`; one that set it for buttons drops it. On a dark side, `--st-side-danger-edge` and `--st-side-danger-ink`.
- Elements draw a focus ring in two parts, light then dark, and no longer read `--st-focus`. `kithtown/ui/focus.css` gives the site's own controls the same ring, and leaves room under a stuck bar.
- On a phone `<st-sheet halves>` and `<st-campaign halves>` stand in one order: name and actions, tabs, side, page. `--st-pages-stick: sticky` keeps the tabs at the top.
- `<st-sign-in>` asks for a password once, with a Show button and its rule under it. A test that filled in "Password again" stops doing so.
- The theme toggle's first press always changes what is on screen.
- The Kith.town section on a game site takes that site's fonts and surfaces; only the mark keeps its colour. Signed out, `<st-link-dialog>` says "Sign in to start a campaign" and nothing about deleting an account.
- The words are "Stop Sign" and "X-Card" everywhere, the Discord bot's included.

**New**

- `kithtown/ui/focus` (`keepPlace`, `markPlace`, `backTo`, `focusWords`, `focusPage`) and `kithtown/ui/say` (`say`): where the keyboard goes when what it pressed is gone, and one polite status line a page.
- `<st-offline>`, `<st-dialog guard>`, `<st-stop-notice band>`, `<st-sign-in reason>`, `<st-state kind="error">`, and `first` on `confirmDialog()`.
- A dialog opened from a menu gives focus back to the menu's button. A question about something that can't be undone starts on its safe button.
- Tabs that don't fit fade at the end that has more, and the picked one stays in view.
- `<st-search>` says how many results it found, and its empty message is no longer a list.
- Checkboxes, radios and selects are drawn alike on every device. High contrast mode shows what is picked, pressed and current. On touch screens small buttons take a 44px press and fields use 16px text.
- Tokens for the corners, head and lettering of dialogs, questions and safety cards.
- `readChangelogWeeks` (`kithtown/astro/changelog`): what's new by the week, new things apart from fixes.
- `zoneLabel` and `zoneName` in the core: "New York, America (GMT-5)".
- The `textFloor` gate: no text under 12px.
