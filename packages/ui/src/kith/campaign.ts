// <st-campaign>: the one layout every campaign page shares, on every site and
// for every role: its head with the tabs to the right of the title, the main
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
// is empty. The main column is a plain block: the page's own `<main>` (st-page's)
// holds the whole campaign. Set `--st-campaign-rail` to change its width (20rem).
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define, slotFilled, hasSlotted, watchChildren } from '../internal/element'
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
      /* The tabs sit to the right of the title, on its line; they wrap under
         it only when the row has no room for both. */
      .top {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: var(--_space-3) var(--_space-5);
      }
      .top > [part='head'] {
        flex: 1 1 18rem;
        min-inline-size: 0;
      }
      .top > [part='tabs'] {
        flex: 0 1 auto;
        min-inline-size: 0;
        margin-inline-start: auto;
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
      [hidden] {
        display: none;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    slots: { type: String },
    railLabel: { type: String, attribute: 'rail-label' },
    hasHead: { state: true },
    hasTabs: { state: true },
    hasRail: { state: true }
  }

  /** What a screen reader calls the rail, in the site's words. */
  declare railLabel: string
  declare hasHead: boolean | undefined
  declare hasTabs: boolean | undefined
  declare hasRail: boolean | undefined

  constructor() {
    super()
    this.railLabel = 'Campaign side'
  }

  /** On a server-rendered page, the slots it fills (`default` for the unnamed one); the Astro component sets it. */
  declare slots: string | undefined

  #stop: (() => void) | undefined

  override connectedCallback(): void {
    super.connectedCallback()
    this.#stop = watchChildren(this, () => {
      this.hasHead = hasSlotted(this, 'head')
      this.hasTabs = hasSlotted(this, 'tabs')
      this.hasRail = hasSlotted(this, 'rail')
    })
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#stop?.()
  }

  protected override render(): TemplateResult {
    return html`<div class="page" part="page">
      <div class="top" part="top">
      <div part="head" ?hidden=${!slotFilled(this.hasHead, this.slots, 'head')}><slot name="head"></slot></div>
      <div part="tabs" ?hidden=${!slotFilled(this.hasTabs, this.slots, 'tabs')}><slot name="tabs"></slot></div>
      </div>
      <div class="body ${slotFilled(this.hasRail, this.slots, 'rail') ? 'has-rail' : ''}" part="body">
        <div class="column" part="main"><slot></slot></div>
        <aside part="rail" aria-label=${this.railLabel} ?hidden=${!slotFilled(this.hasRail, this.slots, 'rail')}><slot name="rail"></slot></aside>
      </div>
    </div>`
  }
}

define('st-campaign', StCampaign)
