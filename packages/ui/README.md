# kithtown/ui

The SRD sites' shared UI as Lit web components. Every site keeps its own look:
the elements read only the `--st-*` role tokens, and each site fills those from
its own theme. Lit first; React and Astro get thin wrappers for the elements a
site uses that way, and `kithtown/ui/ssr` renders any of it on the server with Declarative
Shadow DOM (in Node, Bun or Deno: an Astro build, or a Node server). No game text lives here: the game fills every field.

## Use

```ts
import 'kithtown/ui/citation'              // defines <st-citation>
import { Button } from 'kithtown/ui/react/button'
import Citation from 'kithtown/ui/astro/citation'
```

One subpath per element (lodash style), no root entry, so a page bundles only
what it imports. An element's React and Astro wrappers are the ones `elements.json` names in its
`wrappers`; for another, add the framework there and run `bun scripts/wrappers.ts`. Any framework
can use the tag itself. Lit is a dependency; React, Astro and
`@lit-labs/ssr` are optional peers. The Astro wrappers render on the server, so
an Astro site installs `@lit-labs/ssr` too.

## Elements

| Group | Elements |
| --- | --- |
| Layout | `st-page` (shell: header, main column, footer), `st-split` (the split view for any page: `head`, `tabs` and `actions` across the top, a `side` half that stays in view, the page beside it; `more` ends the side half, and on a phone comes after the page; `side-waits` holds the side's room while it is read), `st-box` |
| Controls | `st-button`, `st-field`, `st-select` (one of a list; its choices are `options`), `st-checkbox`, `st-radio` (always `native`), `st-switch`, `st-tabs` + `st-tab-panel` (+ `st-tab-list`, + `st-tab`), `st-segmented` (`multiple` for any number; no `options` to group the site's own pressed buttons), `st-theme-toggle` (+ `themeHeadScript()`), `st-tooltip` |
| Overlays | `st-dialog` (its head and its `actions`, the main button last, stay in sight while the rest scrolls; `about` is a line under the heading, and `back` names the step before and fires `st-back`; `guard`: once something is typed, a press outside does nothing and Escape asks first), `st-confirm` (+ `confirmDialog()`; with `danger` it starts on the safe button, and `first` puts a quiet button such as "Export a copy first" under the message; `gone` and `kept` say what is deleted and what stays, a line each), `st-save-ask` (+ `askWhichToKeep()`: asks a saved list's questions, this device's value or the account's), `st-popover`, `st-menu` (a row's other actions behind one "More" button: the site's own buttons and links inside, the one that removes last and marked `data-danger`; `native` runs the same around the site's own trigger and `role="menuitem"` rows, in its own look), `st-toaster` (+ `toast()`), `st-rolling` (+ `rolling()`) |
| States | `st-ghost`: soft bars where words will be while they load (`lines`, `heading`, or `box` with `--st-ghost-width` and `--st-ghost-height`; `label=""` on every one after the first; `kithtown/ui/ghost.css` draws it in static HTML before any script, and `--st-ghost-delay` sets its half second; `--st-ghost` is the bars' colour); `st-state` (`line` draws a small one for an empty section): `empty`, `loading`, `not-found`, `offline`, `error` (something that would not load; put "Try again" in `actions`), `sign-in-unavailable`; `st-offline` (one line for under a site's header, there only while the browser is offline, its words in the slot; `st-connection` says when that changes); `st-status` (a state in a word with a dot in its tone: `success`, `warning`, `danger`, `brand`) |
| Character sheets | `st-sheet` (the layout every sheet shares: `head` with the sheet's `pages` (Sheet, Story, Log, as links) to its right and `actions` at the end of the band; one or two `stats` rows under it that fold into the sticky `bar` once they scroll away (the host gets `compact`); the page; and a `rail` (At the table) beside it on a wide screen, under it on a narrow one; a player's own sheet and the campaign's are this one layout, the campaign's adding the Party at the head of the rail; `halves` draws the split view instead: `stats` as a side half that stays in view, `pages` in the header over the page, stacked on a phone, its colours and width set with `--st-side-ground`, `--st-side-ink`, `--st-side` and their like). Every roll button says Roll; its tooltip names the dice. |
| Safety | `st-stop-sign` (the red button floating at the lower left of every page of a campaign, on every site; it asks once, then fires `st-stop`; `games` where a page is about more than one campaign, `runs` for the GM's own page, `unavailable` while a press can't be sent, `x-card` on both where the site calls it the X Card, `--st-stop-sign-lift` to raise it over a bar at the foot, `strip` to give it a solid strip of its own on phones and tablets, with a `tools` slot at its right end), `st-stop-notice` (the pause while it is up; `by`, on the GM's page only, waits to be asked for; `st-resume` takes it down). Both run through Kith.town: `kithtown/kith/worker` has a site's side |
| Rolls | `st-roll-list` (a campaign's rolls, newest first under the day each was made: whose character, who rolled, what, the result and when; `rolls` is every one the page has read, `more` and `busy` its older ones, asked for by `st-more`; a roll's `action` is a button that fires `st-roll-action`; style a result by its `tone` through `::part(result-<tone>)`) |
| GM edits | `st-gm-edits` (one line over a player's sheet that says what their GM changed while they were away: `changes` names each thing; fires `st-see` to open the site's log and `st-seen`. `unseenGmEdits` and `sawGmEdits` of `kithtown/saving/browser` say which are new) |
| Records | `st-save-bar` (a form's Save with what became of it beside it: `state` `unsaved`, `saving`, `saved` or `failed`; it keeps to the foot of the screen while something is unsaved), `st-inbox-item` (one thing waiting on someone: status, source and time, a heading, a line of facts, its buttons; `quiet` for what can wait), `st-month` (a month as a calendar; each day is a slot named by its ISO date; on a phone a day is one button with a dot per child, and `st-pick` says which was pressed so the site lists that day) |
| Reference | `st-citation` ("SRD 2.0 p.12", or with `printings` a line of them: "Core p.12 // Errata p.3") |
| Search | `st-search` (combobox; `variant="hero"` for the landing box; `starters` are offered before anything is typed, and a result can carry a `description`) |
| Sharing | `st-share` (who can see one thing a player shares, as radios over the core's `Visibility`, the answers and words the site's own; its link answer opens onto the address and a Copy button, with `qr` and `aside` slots beside them; `st-change` is cancelable so a page can save first) |
| Prose | `st-prose` (light DOM; also `kithtown/ui/prose.css`), `st-note` (errata, notes, warnings; `inline` for one line with a tag) |
| Account | `st-account-menu` (sign-in link, or the signed-in player's menu; `native` runs a menu of the site's own trigger and rows), `signOutHere()` (`kithtown/ui/sign-out`, not an element: Sign out for a site that keeps a player's work in the browser; sends what is waiting, warns about what the account does not have, ends the session, then clears this browser's copy) |
| App | `st-install-prompt` (`native` keeps the site's own button as its child; `holdInstallOffer` takes an offer caught before it loads; hide `st-install-prompt[native]:not([available])` in the site's stylesheet, since the child shows until the element is defined), `st-backup-tools` (Import and Export all for a list kept in the browser; the site's own buttons in its `import` and `export` slots), `st-discord-reply` (a picture of the site's bot answering, in Discord's own colours) |
| Footer | `st-footer` with the `st-tip-jar` (Jrvs's Ko-fi link; an empty `href` hides it), the `st-kithtown-stamp` and the `st-jrvs-works-stamp`; add `<randsum-rolls-by slot="stamps">` from `@randsum/ui` on a site that rolls dice (it comes first: Rolls by RANDSUM, Kith.town, then JRVS.works) |

### Helpers that draw nothing

| Entry | What it does |
| --- | --- |
| `kithtown/ui/focus` | where the keyboard goes when what it pressed is gone (`keepPlace`, `markPlace`, `backTo`), and `pressable(off, press)`: a button with nothing left to do that keeps the focus |
| `kithtown/ui/translated` | a React page that keeps working while the browser translates it: `survivesTranslation()`, once, before the first render |
| `kithtown/ui/say` | `say(text)`: one polite status line a page |
| `kithtown/ui/held` | `hold(tell)`: a page's parts land together, four seconds at most. `kithtown/ui/held.css` draws it, with `<st-ghost>`s in the room held; in React `useHeldWhile(waiting)` from `kithtown/ui/react/held` |
| `kithtown/ui/page-change` | one page to the next with nothing blank between: `changePage(update, waits)` round an app's own page change, `ARRIVAL_SCRIPT` and `pageDrawn(waits)` for an app opened from another document. `kithtown/ui/page-change.css` draws it, and with `PAGE_CHANGE_STYLE` inline in each head is all a static site needs; the site's bar wears `data-st-bar` |
| `kithtown/ui/stepper` | `Stepper`: a number with − and + that follows each press at once, whatever its saves are doing |
| `kithtown/ui/roving` | `roving(row, items)`: one Tab stop for a row of buttons, arrows, Home and End inside it |
| `kithtown/ui/stuck` | `makeRoom(bar, edge)`: scroll-padding as tall as a stuck bar, so it never covers what has the focus; `showTop(list)`: back to the top of a list that changed out of sight |

### Kith.town's own (`kithtown/kith/ui/…`)

The kit never needs Kith.town, so what belongs to it is an area a site opts
into by importing it: `kithtown/kith/ui/campaign-card`, and its React wrapper at
`kithtown/kith/ui/react/…`. From `kithtown`
the area is `kithtown/kith/ui/…`, beside `kithtown/kith/worker` and
`kithtown/kith/core`. A page that server-renders one of these elements itself
uses `kithtown/kith/ui/ssr` in place of `kithtown/ui/ssr`.

| Group | Elements |
| --- | --- |
| Campaigns | `st-campaign` (the layout every campaign page shares: `head` with `tabs` to its right, wrapping under it only when there is no room; the main column, a plain block inside the page's `<main>`; and a `rail` beside it on a wide screen, under it on a narrow one; roles change what goes in the slots, never the layout; `halves` draws the split view, `st-sheet`'s own: the rail as the side half, the tabs in the header, `actions` at its end; wrap it in `st-tabs` and slot an `st-tab-list` into `tabs`), `st-campaign-card` (one campaign as a card that links to it: art, crest, name, a line, its game, and at its foot the seats left or when it meets next, beside Kith.town's mark; `campaign` takes Kith's public directory entry, which names no people, and the card never fetches; an app that knows its reader adds `lead`, the GM's name, `mine`, and `asked` where they wait for an answer; `variant="member"` is instead the page that fills a campaign's Kith.town tab on a game site: not a link, and always open, in the site's own colours and fonts, with only the mark in Kith.town's, with the next session, who's coming and the reader's In / Maybe / Out (`st-answer`: the site saves it and hands the card the new `answer`), the Discord channel, the sessions after it, the last recap and a button to Kith.town, from the optional member fields of the same `campaign`, plus a `member` slot for a site's own extras; it never fetches or writes, so the site sends the answer; `memberCampaign(table)`, called where the card renders (in the browser: the module defines the element), turns the `ManagedTable` a site's Worker reads from Kith into that `campaign`). Sessions, RSVP, recaps and Discord live in Kith.town; the kit only draws them. |
| The Kith.town tab | `st-kith-tab` (what a game site's Kith.town tab holds: the campaign's section, or why there is none in words, and its GM's switch that shows it to players). Its `reader` is a `KithSideReader` (`kithtown/kith/ui/side`, not an element): the site gives it the calls, and it keeps when to ask again and what an answer may replace |
| Hearing of sessions | `st-hear-how` (asks a player who has joined how they want to hear about sessions: email, Discord or only on Kith.town; nothing once they have answered; `send` is the site's way to `<campaign>/kith/hearing/`) |
| What waits | `st-waiting` (a count in the header, `src` the site's `waiting/` and `account` who is signed in: pressed, it lists what is in their Kith.town Inbox and which characters a GM edited. `unseen` leaves out the edits this browser has shown) |
| After a session | `st-after-session` (`session` is the `after` of the campaign's Kith side: its GM has a card to write the recap and pick the next date, until each is done; everybody in it has one line with the recap and the next date) |
| Finding a campaign | `st-next-step` (over a finished character in no campaign: start one at `start`, open an invite link, whose code goes on the end of `join`, or "I play solo", which stops the asking in that browser; with `invite`, over a campaign of one, its link ready to copy; fires `st-join` and `st-solo`) |
| Link | `st-link-dialog` (asked before a player's first campaign on a game site: campaigns are kept on Kith.town, what each side keeps, and what goes if they delete their Kith.town account; signed out, only that they sign in first; `site`, `keeps` and `returns` are the site's words, `signed-out`, `linked`, `existing` (a campaign the site already keeps, put on Kith.town as it is), `away` (Kith.town isn't answering: wait, and `st-retry` asks again), `busy` and `error` its state; `tables` offers the tables they already run there; fires `st-link` with the one picked, or null for a new one, and `st-cancel`) |
| Hand over | `st-hand-over` (a campaign's GM hands it to one of its `players`: `goes` and `stays` say what moves and what doesn't, `gm` is what the game calls a GM, `busy` and `error` its state; fires `st-hand-over` with who was picked, and `st-cancel`. The Worker's half is `handOver` of `kithCampaigns`) |
| Safety | `st-safety` (a campaign's Safety tab on a game site: what the stop sign does, its lines and veils, its codes of conduct and a suggestion box; Kith.town keeps them all, and `send` is the site's way there; `x-card`, `runner` and `runs` as for the stop sign) |
| Wiki | `st-wiki` (a campaign's wiki on a game site's Wiki tab: its pages by kind, one page, its history and its editor; Kith.town keeps it and says who may do what. `door` is `wikiDoor(url)`, to where the site's Worker answers `answerKithWiki`; `view` is what is open and `to` its address on the site, `wikiViewOf` and `wikiQuery` (`kithtown/kith/core`) reading and writing it, and `st-wiki-go` says where a press led; `drafts` names the reader and campaign that words not saved yet are kept under, in the tab, until `signOutHere` clears them; `startWikiPage` begins one from an NPC of the site's; `--st-gm-ink` colours what only the GM sees) |
| Your campaigns | `st-campaign-row` (a campaign its reader is in, as one row: a small picture, its name, when it meets next or how it stands, its game and seats, and "GM" where they run it) |
| Sign-in | `st-sign-in` (light DOM, so password managers see it; also `kithtown/kith/ui/sign-in.css`; the one sign-in page every site shows against `createAuth`'s routes: `view` `sign-in`, `sign-up`, `forgot`, `reset`, `verify` or `add-password` (the last three read the emailed `?token=`), `methods` `email google discord`, then to the address's `?to=` (a path on the site only); `heading` names what they are on the way to ("Join The Rust Road"), with making an account and signing in side by side; `reason` says why somebody was sent there, or what happens next; `sites` and `?site=` name the sibling a central site signs its visitors in for) |

`st-button` with `toggle` is a toggle button: it announces whether it is
`pressed`, and a pressed one is lit in the brand. The page sets `pressed` on
click. A link-style button takes
`rel` (with `noopener` added for a new tab). It is not a
form's default button: a browser presses only a native button on Enter, so a
form with more than one field keeps a hidden native `<button type="submit">`
(disabled with it) beside the kit's. `<st-button native>` wraps the site's own `<button>` or `<a>` instead of
drawing one: it stays in the page, so it is the form's default button, tests
find it by role and it works before script. Its look is the site's own rules,
or the kit's from `kithtown/ui/button.css` (by `variant` and `size`, every
selector in `:where()`), so a site keeps its current button styles by keeping
its classes. `st-kithtown-stamp` and `st-jrvs-works-stamp` take `target` (and
`st-footer` passes its `stamp-target` on), for a screen a click must not leave.
`st-footer`'s `stamp` (`framed` or `open`) is the JRVS.works stamp's finish only;
the Kith Framework stamp is always framed, takes `mark-only` for a narrow row, and is
the footer's `kithtown-stamp` part. The tip jar is its `tip-jar` part, link height, ahead of the stamps.

`st-box native` is a site's own panel: the site's element goes in the slot,
or the host wears the site's classes, and the element draws nothing (no
border, ground, ink, label tab or padding), so a site whose panels look like
its own still says they are the kit's box, with no script.

`st-page native` is the shell alone, for a site whose page keeps its own
`<header>`, `<main>` and `<footer>`: they go in the slot in that order, and the
element adds no landmark and draws nothing. `kithtown/ui/page.css` is the whole
layout (a screen tall, `<main>`, or the child marked `data-main`, taking the spare
height, a plain block on paper), so it needs no script.

`st-field`, `st-select`, `st-checkbox` and `st-radio` take `native` the same way: the
site's own label and `<input>` (or `<textarea>`, `<select>`) go in the slot and
stay in the page, the host draws nothing and joins no form, and the browser
groups native radios by `name`. Their kit look is `kithtown/ui/field.css` and
`kithtown/ui/choice.css`, every selector in `:where()`. `st-radio` comes only
this way.

Tabs drawn by `st-tabs` live in its shadow root, so a panel cannot name its
tab by id. Where a screen reader must follow that link (`aria-labelledby`,
`aria-controls`), write the tabs as `<st-tab>`s inside the `st-tab-list`, one
per panel in order: they stay in the page, and are server-rendered as tabs; once the
script runs, each tab and its panel name each other by id. Written tabs with
no `st-tab-panel` stand alone: the page shows its own regions (each tab's own
`aria-controls`), and `selected` and `st-change` count tabs.

Events are `st-*` (`st-change`, `st-select`, `st-close`, …), bubbling and
composed, except `st-toggle`, which stays on the element that opened or closed
so a parent never hears a nested one. Form controls also fire `change`, take
part in the form around them under their `name`, and follow a disabled
fieldset.

## Theme

Set the role tokens on `:root` (or any element, for a section). Every role has
a neutral fallback, so an unthemed page still reads.

| Role | What it colours |
| --- | --- |
| `--st-ground`, `--st-raised`, `--st-sunken`, `--st-overlay` | page, panels, wells, dialog backdrop |
| `--st-line`, `--st-line-strong` | borders, input borders |
| `--st-ink`, `--st-ink-muted`, `--st-ink-subtle` | text, secondary text, hints |
| `--st-brand`, `--st-on-brand` | primary actions, links, selection |
| `--st-accent` | marks (errata) |
| `--st-danger`, `--st-on-danger`, `--st-danger-edge` | the button that can't be taken back: fill, words, edge. One red on every site, so leave them unset; a site that sets them sets them together |
| `--st-danger-ink` | red words and outlines, lighter on dark by itself |
| `--st-success`, `--st-warning` | status |
| `--st-chosen`, `--st-on-chosen` | what is picked: a pressed button, a segment (optional) |
| `--st-ring`, `--st-ring-edge` | the two parts of the focus ring, light then dark, so it shows on any ground (optional). `kithtown/ui/focus.css` draws the same ring on the site's own controls |
| `--st-dialog-radius`, `--st-dialog-head`, `--st-dialog-on-head`, `--st-heading-case`, `--st-button-case` | corners, head and lettering of dialogs, questions and safety cards (optional) |
| `--st-pages-stick`, `--st-pages-ground` | `sticky` keeps a sheet's or campaign's row of pages at the top of a phone, on that ground (optional) |
| `--st-field-ground` | the ground of a text field, where it isn't `--st-raised` (optional) |
| `--st-font-body`, `--st-font-display`, `--st-font-mono` | type |
| `--st-radius`, `--st-radius-lg`, `--st-shadow`, `--st-texture` | shape, depth, ground pattern |
| `--st-text-*`, `--st-space-1`…`6`, `--st-tap`, `--st-motion` | scale (optional) |
| `--st-frame`, `--st-gutter` | the content width the header, main column and footer share, and the least space beside it (72rem, 1rem). `st-page` and `st-footer` read them; `kithtown/ui/frame.css` gives a site's own header the same edges (`.st-frame` on its inner row, or `.st-frame-inset` on a full-bleed bar) |

`kithtown/ui/themes/sage.css` is dev.kith.town's theme (Sage, light and dark), and
an example of a full set.

MIT. Part of [the Kith Framework](https://dev.kith.town).
