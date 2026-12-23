# @kithtown/ui

The SRD sites' shared UI as Lit web components. Every site keeps its own look:
the elements read only the `--st-*` role tokens, and each site fills those from
its own theme. Lit first; React, Vue and Astro get thin wrappers, Svelte gets
types, and `@kithtown/ui/ssr` renders any of it on the server with Declarative
Shadow DOM (in Node, Bun or Deno: an Astro build, or a Node server). No game text lives here: the game fills every field.

## Use

```ts
import '@kithtown/ui/entity-card'           // defines <st-entity-card>
import { EntityCard } from '@kithtown/ui/react/entity-card'
import { EntityCard } from '@kithtown/ui/vue/entity-card'
import EntityCard from '@kithtown/ui/astro/entity-card'
import type {} from '@kithtown/ui/svelte'   // tag types for Svelte markup
```

One subpath per element (lodash style), no root entry, so a page bundles only
what it imports. React, Vue and Astro have one wrapper per element. Svelte has
one entry, `@kithtown/ui/svelte`, because Svelte 5 uses a custom element as it
is: it needs the tags' types and nothing to run. Lit is a dependency; React, Vue, Svelte, Astro and
`@lit-labs/ssr` are optional peers. The Astro wrappers render on the server, so
an Astro site installs `@lit-labs/ssr` too.

## Elements

| Group | Elements |
| --- | --- |
| Layout | `st-page` (shell: header, main column, footer), `st-box`, `st-stack`, `st-cluster` |
| Controls | `st-button`, `st-field`, `st-select` (one of a list; its choices are `options`), `st-checkbox`, `st-radio-group` + `st-radio`, `st-switch`, `st-tabs` + `st-tab-panel` (+ `st-tab-list`, + `st-tab`), `st-segmented` (`multiple` for any number; no `options` to group the site's own pressed buttons), `st-theme-toggle` (+ `themeHeadScript()`), `st-tooltip` |
| Overlays | `st-dialog`, `st-confirm` (+ `confirmDialog()`), `st-popover`, `st-toaster` (+ `toast()`), `st-rolling` (+ `rolling()`) |
| States | `st-state`: `empty`, `loading`, `not-found`, `offline`, `sign-in-unavailable`; `st-status` (a state in a word with a dot in its tone: `success`, `warning`, `danger`, `brand`) |
| Character sheets | `st-sheet` (the layout every sheet shares: `head` with the sheet's `pages` (Sheet, Story, Log, as links) to its right and `actions` at the end of the band; one or two `stats` rows under it that fold into the sticky `bar` once they scroll away (the host gets `compact`); the page; and a `rail` (At the table) beside it on a wide screen, under it on a narrow one; a player's own sheet and the campaign's are this one layout, the campaign's adding the Party at the head of the rail; `halves` draws the split view instead: `stats` as a side half that stays in view, `pages` in the header over the page, stacked on a phone, its colours and width set with `--st-side-ground`, `--st-side-ink`, `--st-side` and their like), `st-stat-row` (one row of stats: cells on one strip split by rules, buttons such as Undo and Roll in `end`; `tiles` for cells drawn as separate tiles), `st-sheet-columns` (the Sheet page's sections side by side, each a stack of its own, wrapping to one column on a phone: no tabs inside the page). Every roll button says Roll; its tooltip names the dice. |
| Safety | `st-stop-sign` (the red button floating at the lower left of every page of a campaign, on every site; it asks once, then fires `st-stop`; `games` where a page is about more than one campaign, `runs` for the GM's own page, `unavailable` while a press can't be sent, `x-card` on both where the site calls it the X Card, `--st-stop-sign-lift` to raise it over a bar at the foot), `st-stop-notice` (the pause while it is up; `by`, on the GM's page only, waits to be asked for; `st-resume` takes it down). Both run through Kith.town: `kithtown/kith/worker` has a site's side |
| Live play | `st-live` (the live dashboard every site shares, the screen a table plays from: a thin `bar` and a `strip` of notices on top, the main area (default slot) with the `side` column to its right and the `bottom` row under both, each `bottom` child one cell, the group centred under `--st-live-main-max`, and a `foot`; on a narrow screen the main area fills the screen and the regions become tabs at the foot, named by `main-label`, `side-label`, `bottom-label`, with `pinned` above them; `open` and `st-live-open`; a region's children with `data-live-tab` (and `data-live-name`) become their own phone tabs, ordered by `tab-order`; a site with its own tab row puts it in the `tabs` slot; `waiting` puts a dot on a tab; `mode="table"` swaps the regions for the `focus` slot and keeps the screen awake). The host takes the window below its own top (or `--st-live-height`), a whole screen like an app (`foot` is a status line that gives way to the tabs on a phone, not the site footer); call `refit()` when something above it changes without a resize. `--st-live-inset-top`, `-right`, `-bottom` and `-left` keep the whole frame clear of chrome drawn over it (a Discord Activity's safe areas). |
| Records | `st-data-table` (light DOM around the site's `<table>`; also `@kithtown/ui/data-table.css`; a header with `data-sort` of `text`, `number` or `date` sorts its column, a cell's `data-value` sorts in place of its text), `st-inbox-item` (one thing waiting on someone: status, source and time, a heading, a line of facts, its buttons), `st-month` (a month as a calendar; each day is a slot named by its ISO date) |
| Reference | `st-entity-card` (header-only row that expands), `st-stat-block`, `st-citation` ("SRD 2.0 p.12", or with `printings` a line of them: "Core p.12 // Errata p.3") |
| Search | `st-search` (combobox; `variant="hero"` for the landing box) |
| Sharing | `st-share` (who can see one thing a player shares, as radios over the core's `Visibility`, the answers and words the site's own; its link answer opens onto the address and a Copy button, with `qr` and `aside` slots beside them; `st-change` is cancelable so a page can save first) |
| Prose | `st-prose` (light DOM; also `@kithtown/ui/prose.css`), `st-note` (errata, notes, warnings; `inline` for one line with a tag) |
| Account | `st-account-menu` (sign-in link, or the signed-in player's menu; `native` runs a menu of the site's own trigger and rows), `signOutHere()` (`@kithtown/ui/sign-out`, not an element: Sign out for a site that keeps a player's work in the browser; sends what is waiting, warns about what the account does not have, ends the session, then clears this browser's copy) |
| App | `st-install-prompt` (`native` keeps the site's own button as its child; `holdInstallOffer` takes an offer caught before it loads; hide `st-install-prompt[native]:not([available])` in the site's stylesheet, since the child shows until the element is defined), `st-backup-tools` (Import and Export all for a list kept in the browser; the site's own buttons in its `import` and `export` slots), `st-discord-reply` (a picture of the site's bot answering, in Discord's own colours) |
| Footer | `st-footer` with the `st-tip-jar` (Jrvs's Ko-fi link; an empty `href` hides it), the `st-kithtown-stamp` and the `st-jrvs-works-stamp`; add `<randsum-rolls-by slot="stamps">` from `@randsum/ui` on a site that rolls dice (it comes first: Rolls by RANDSUM, Kith.town, then JRVS.works) |

### Kith.town's own (`@kithtown/ui/kith/…`)

The kit never needs Kith.town, so what belongs to it is an area a site opts
into by importing it: `@kithtown/ui/kith/campaign-card`, and its wrappers at
`@kithtown/ui/kith/react/…`, `kith/vue/…` and `kith/astro/…`. From `kithtown`
the area is `kithtown/kith/ui/…`, beside `kithtown/kith/worker` and
`kithtown/kith/core`. A page that server-renders one of these elements itself
uses `@kithtown/ui/kith/ssr` in place of `@kithtown/ui/ssr`, and Svelte's types
for them are `@kithtown/ui/kith/svelte`.

| Group | Elements |
| --- | --- |
| Campaigns | `st-campaign` (the layout every campaign page shares: `head` with `tabs` to its right, wrapping under it only when there is no room; the main column, a plain block inside the page's `<main>`; and a `rail` beside it on a wide screen, under it on a narrow one; roles change what goes in the slots, never the layout; `halves` draws the split view, `st-sheet`'s own: the rail as the side half, the tabs in the header, `actions` at its end; wrap it in `st-tabs` and slot an `st-tab-list` into `tabs`), `st-campaign-card` (one campaign as a card that links to it: art, crest, name, a line, its game, and at its foot the seats left or when it meets next, beside Kith.town's mark; `campaign` takes Kith's public directory entry, which names no people, and the card never fetches; an app that knows its reader adds `lead`, the GM's name, and `mine`; `variant="member"` is instead the Kith.town section that leads a campaign's home (its Overview tab, first in the main column) on a game site: not a link but a collapsible panel in Kith's Lantern colours with the next session, who's coming and the reader's In / Maybe / Out (`st-answer`: the site saves it and hands the card the new `answer`), the Discord channel, the sessions after it, the last recap and a button to Kith.town, from the optional member fields of the same `campaign`, plus a `member` slot for a site's own extras; it never fetches or writes, so the site sends the answer; `memberCampaign(table)`, called where the card renders (in the browser: the module defines the element), turns the `ManagedTable` a site's Worker reads from Kith into that `campaign`). Their Astro components tell the server which slots are filled (`slots`), so an empty part never shows before the script runs. Sessions, RSVP, recaps and Discord live in Kith.town; the kit only draws them. |
| Link | `st-link-dialog` (asked before a player's first campaign on a game site: campaigns are kept on Kith.town, what each side keeps, and what goes if they delete their Kith.town account; `site`, `keeps` and `returns` are the site's words, `signed-out`, `linked`, `away` (Kith.town isn't answering: wait, and `st-retry` asks again), `busy` and `error` its state; `tables` offers the tables they already run there; fires `st-link` with the one picked, or null for a new one, and `st-cancel`) |
| Safety | `st-safety` (a campaign's Safety tab on a game site: what the stop sign does, its lines and veils, its codes of conduct and a suggestion box; Kith.town keeps them all, and `send` is the site's way there; `x-card`, `runner` and `runs` as for the stop sign) |
| Tables | `st-managed-by` (one line on a game site's table page: where the table is run on Kith.town, or an invitation to run it there; its default slot replaces the link's words) |
| Sign-in | `st-sign-in` (light DOM, so password managers see it; also `@kithtown/ui/kith/sign-in.css`; the one sign-in page every site shows against `createAuth`'s routes: `view` `sign-in`, `sign-up`, `forgot`, `reset` or `verify` (the last two read the emailed `?token=`), `methods` `email google discord`, then to the address's `?to=` (a path on the site only); `sites` and `?site=` name the sibling a central site signs its visitors in for) |

`st-button` with `toggle` is a toggle button: it announces whether it is
`pressed`, and a pressed one is lit in the brand. The page sets `pressed` on
click. A link-style button takes
`rel` (with `noopener` added for a new tab). It is not a
form's default button: a browser presses only a native button on Enter, so a
form with more than one field keeps a hidden native `<button type="submit">`
(disabled with it) beside the kit's. `<st-button native>` wraps the site's own `<button>` or `<a>` instead of
drawing one: it stays in the page, so it is the form's default button, tests
find it by role and it works before script. Its look is the site's own rules,
or the kit's from `@kithtown/ui/button.css` (by `variant` and `size`, every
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
element adds no landmark and draws nothing. `@kithtown/ui/page.css` is the whole
layout (a screen tall, `<main>`, or the child marked `data-main`, taking the spare
height, a plain block on paper), so it needs no script.

`st-field`, `st-select`, `st-checkbox` and `st-radio` take `native` the same way: the
site's own label and `<input>` (or `<textarea>`, `<select>`) go in the slot and
stay in the page, the host draws nothing and joins no form, and the browser
groups native radios by `name`. Their kit look is `@kithtown/ui/field.css` and
`@kithtown/ui/choice.css`, every selector in `:where()`. Drawn by the kit,
`st-radio`s sit in an `st-radio-group`, which is the radiogroup: it holds the
`value`, joins the form under its `name`, moves the choice with the arrow keys
and fires `change`.

Tabs drawn by `st-tabs` live in its shadow root, so a panel cannot name its
tab by id. Where a screen reader must follow that link (`aria-labelledby`,
`aria-controls`), write the tabs as `<st-tab>`s inside the `st-tab-list`, one
per panel in order: they stay in the page, and are server-rendered as tabs; once the
script runs, each tab and its panel name each other by id. Written tabs with
no `st-tab-panel` stand alone: the page shows its own regions (each tab's own
`aria-controls`), and `selected` and `st-change` count tabs.

Events are `st-*` (`st-change`, `st-select`, `st-close`, …), bubbling and
composed, except `st-toggle`, which stays on the element that opened or closed
so a card never hears a nested card. Form controls also fire `change`, take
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
| `--st-danger`, `--st-on-danger`, `--st-success`, `--st-warning` | status |
| `--st-focus` | focus rings |
| `--st-font-body`, `--st-font-display`, `--st-font-mono` | type |
| `--st-radius`, `--st-radius-lg`, `--st-shadow`, `--st-texture` | shape, depth, ground pattern |
| `--st-text-*`, `--st-space-1`…`6`, `--st-tap`, `--st-motion` | scale (optional) |
| `--st-frame`, `--st-gutter` | the content width the header, main column and footer share, and the least space beside it (72rem, 1rem). `st-page` and `st-footer` read them; `@kithtown/ui/frame.css` gives a site's own header the same edges (`.st-frame` on its inner row, or `.st-frame-inset` on a full-bleed bar) |

`@kithtown/ui/themes/sage.css` is dev.kith.town's theme (Sage, light and dark), and
an example of a full set.

MIT. Part of [the Kith Framework](https://dev.kith.town).
