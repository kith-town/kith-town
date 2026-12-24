// <st-campaign>: the one layout every campaign page shares, on every site and
// for every role: its head, the tabs on their own line under it, the main
// column and a side rail.
// What differs by role is what the site puts in each slot, never the layout.
// The first tab (Overview) is the campaign's home, and its main column opens
// on the Kith.town section (`<st-campaign-card variant="member">`), or, for a
// campaign not on Kith.town yet, an `<st-managed-by>` line, for every role.
// An invite to join (its link, or the button that makes one) is the rail's
// first section on the site's own campaign pages, so inviting is in one place
// whatever tab is open.
// The rail sits beside the main column on a wide screen and under it on a
// narrow one (it wraps by the space it is given; no container query, so the
// host is no containing block for what is inside it).
//
//   <st-tabs label="Campaign">
//     <st-campaign rail-label="Campaign side">
//       <header slot="head"><h1>The Drowned Lantern</h1>…</header>
//       <st-tab-list slot="tabs"><st-tab>Overview</st-tab><st-tab>Party</st-tab></st-tab-list>
//       <st-tab-panel>…</st-tab-panel>
//       <st-tab-panel>…</st-tab-panel>
//       <section slot="rail">…</section>
//     </st-campaign>
//   </st-tabs>
//
// The tabs are the kit's: wrap the campaign in `<st-tabs>` and put its
// `<st-tab-list>` in the `tabs` slot, the panels in the main column. A site
// whose tabs are its own routes puts links there instead.
// The rail is an `<aside>` named by `rail-label`; it is left out when the slot
// is empty. `halves` draws the split view instead, off unless a site turns it
// on: the rail becomes the side half, in view the whole way down (on a phone, under the tabs),
// with the head over it and the tabs in the header over the main column; an
// `actions` slot holds the page's buttons at the header's far end. What a tab
// says is not said again in the side half. It takes `st-sheet`'s side colours
// and sizes (`--st-side…`), so a campaign and its sheets are one shape.
// The main column is a plain block: the page's own `<main>` (st-page's) holds
// the whole campaign. Set `--st-campaign-rail` to change its width (20rem).
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define, slotFilled, hasSlotted, watchChildren } from '../internal/element'
import { SideHeight, halvesStyles } from '../internal/halves'
import { tokens } from '../internal/styles'

export class StCampaign extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      /* Never wider than the site's frame (--st-frame), the header's width,
         even in a column that is. */
      :host {
        display: block;
        /* Its column's whole width: auto margins alone would shrink it to its
           words in a flex column. */
        inline-size: 100%;
        max-inline-size: var(--_frame);
        margin-inline: auto;
        color: var(--_ink);
        font: var(--_text-md) / 1.45 var(--_font-body);
      }
      /* A row that scrolls inside it (a phone's tabs) never widens the page. */
      .page {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--_space-4);
      }
      /* The tabs have the line under the head to themselves, over the section
         they change, so a name of any length never moves them. */
      .top {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--_space-3);
      }
      .body {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        gap: var(--_space-5);
      }
      .column,
      aside {
        display: grid;
        align-content: start;
        gap: var(--_space-4);
        min-inline-size: 0;
      }
      /* The sidebar pattern: the rail keeps its width beside the column until
         the column would drop under 60% of the row, then sits under it. */
      .column {
        flex: 999 1 0;
        min-inline-size: 60%;
      }
      aside {
        flex: 1 1 var(--st-campaign-rail, 20rem);
      }
    `,
    halvesStyles,
    css`
      .light > .column {
        margin-block-start: var(--_space-4);
      }
      [hidden] {
        display: none !important;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    slots: { type: String },
    railLabel: { type: String, attribute: 'rail-label' },
    halves: { type: Boolean, reflect: true },
    hasHead: { state: true },
    hasActions: { state: true },
    hasTabs: { state: true },
    hasRail: { state: true }
  }

  /** What a screen reader calls the rail, in the site's words. */
  declare railLabel: string
  /** The split view: the rail as a side half that stays in view, the tabs in the header over the main column. */
  declare halves: boolean
  declare hasHead: boolean | undefined
  declare hasActions: boolean | undefined
  declare hasTabs: boolean | undefined
  declare hasRail: boolean | undefined

  constructor() {
    super()
    this.railLabel = 'Campaign side'
    this.halves = false
    new SideHeight(this)
  }

  /** On a server-rendered page, the slots it fills (`default` for the unnamed one); the Astro component sets it. */
  declare slots: string | undefined

  #stop: (() => void) | undefined

  override connectedCallback(): void {
    super.connectedCallback()
    this.#stop = watchChildren(this, () => {
      this.hasHead = hasSlotted(this, 'head')
      this.hasActions = hasSlotted(this, 'actions')
      this.hasTabs = hasSlotted(this, 'tabs')
      this.hasRail = hasSlotted(this, 'rail')
    })
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#stop?.()
  }

  protected override render(): TemplateResult {
    const filled = (seen: boolean | undefined, name: string) => slotFilled(seen, this.slots, name)
    const rail = filled(this.hasRail, 'rail')
    const actions = html`<div part="actions" ?hidden=${!filled(this.hasActions, 'actions')}><slot name="actions"></slot></div>`
    if (this.halves)
      return html`<div class="halves ${rail ? 'has-side' : ''}" part="page">
        <div part="head" ?hidden=${!filled(this.hasHead, 'head')}><slot name="head"></slot></div>
        ${actions}
        <div part="tabs" ?hidden=${!filled(this.hasTabs, 'tabs')}><slot name="tabs"></slot></div>
        <aside class="side" part="rail" aria-label=${this.railLabel} ?hidden=${!rail}><div class="stay"><slot name="rail"></slot></div></aside>
        <div class="light" part="body"><div class="column" part="main"><slot></slot></div></div>
      </div>`
    return html`<div class="page" part="page">
      <div class="top" part="top">
      <div part="head" ?hidden=${!filled(this.hasHead, 'head')}><slot name="head"></slot></div>
      ${actions}
      <div part="tabs" ?hidden=${!filled(this.hasTabs, 'tabs')}><slot name="tabs"></slot></div>
      </div>
      <div class="body ${rail ? 'has-rail' : ''}" part="body">
        <div class="column" part="main"><slot></slot></div>
        <aside part="rail" aria-label=${this.railLabel} ?hidden=${!rail}><slot name="rail"></slot></aside>
      </div>
    </div>`
  }
}

define('st-campaign', StCampaign)
