// <st-split>: the split view for any page, whatever it is of: the page's name
// across the top, a side half that stays in view and says what the page is of,
// and the page beside it. A campaign's and a sheet's pages wear the same shape
// (`<st-campaign halves>`, `<st-sheet halves>`); this one names no campaign.
//
//   <st-split side-label="About this page">
//     <h1 slot="head">Weapons</h1>
//     <nav slot="tabs">…</nav>
//     <div slot="actions">…</div>
//     <p slot="side">Forty-two weapons, by tier.</p>
//     <div slot="more">Filters, small print</div>
//     …the page…
//   </st-split>
//
//   | head  | tabs    actions |      on a phone:  | head   actions |
//   | side  | the page        |                   | tabs           |
//   | more  |                 |                   | side, page, more |
//
// `more` is what goes with the side half but would push the page down a phone:
// beside the page it ends the side half, and in one column it comes after the
// page. It is one element moved, not two copies, so nothing in it is read twice
// or loses what was typed. Every slot but the page may be left out; with
// neither `side` nor `more` the page has the whole width. A page whose side is
// still being read sets `side-waits`: the side half stands empty until it comes,
// so nothing moves when it does (`--st-side-room`, 6rem, is its height on a phone).
//
// The side half's colours are `--st-side-ground`, `--st-side-ink` and their
// like, its width `--st-side` (22rem), its padding `--st-side-padding`; under a
// sticky header set `--st-side-top`. It keeps to the site's frame: a site that
// paints it to the window's edges sets `max-inline-size: none`, and puts the
// frame's edge in `--st-side` and `--st-side-padding`. The page's own `<main>`
// holds it.
//
// Parts: page, head, actions, tabs, side, body, main, more.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define, hasSlotted, slotFilled, watchChildren } from './internal/element'
import { SideHeight, drawHalves, halvesStyles } from './internal/halves'
import { tokens } from './internal/styles'

/** Where `halvesStyles` sets the halves side by side. */
const BESIDE = '(min-width: 60rem)'

export class StSplit extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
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
      [part='main'] {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        align-content: start;
        gap: var(--_space-4);
        min-inline-size: 0;
        margin-block-start: var(--_space-4);
      }
      [part='side'][aria-busy] .stay {
        min-block-size: var(--st-side-room, 6rem);
      }
      .more {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--_space-4);
      }
    `,
    halvesStyles,
    css`
      /* Drawn on a server, which can't know the window: a phone has it after the
         page once the script is in, and not over the page until then. */
      @media not (min-width: 60rem) {
        .unplaced {
          display: none;
        }
      }
      [hidden] {
        display: none !important;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    slots: { type: String },
    sideLabel: { type: String, attribute: 'side-label' },
    sideWaits: { type: Boolean, attribute: 'side-waits' },
    stacked: { type: Boolean, reflect: true },
    wide: { state: true },
    hasHead: { state: true },
    hasActions: { state: true },
    hasSide: { state: true },
    hasMore: { state: true },
    hasTabs: { state: true }
  }

  /** What a screen reader calls the side half, in the site's words. */
  declare sideLabel: string
  /** The side half is still to come: its room is held. */
  declare sideWaits: boolean
  /** On a server-rendered page, the slots it fills (`default` for the unnamed one); the Astro component sets it. */
  declare slots: string | undefined
  /** Set while it is too narrow for two halves, however wide the window is (a dialog). */
  declare stacked: boolean
  /** Whether the window is wide enough for two; undefined where there is none. */
  declare wide: boolean | undefined
  declare hasHead: boolean | undefined
  declare hasActions: boolean | undefined
  declare hasSide: boolean | undefined
  declare hasMore: boolean | undefined
  declare hasTabs: boolean | undefined

  constructor() {
    super()
    this.sideLabel = 'About this page'
    this.sideWaits = false
    this.stacked = false
    new SideHeight(this)
  }

  #stop: (() => void) | undefined
  #window: MediaQueryList | undefined
  readonly #resized = (): void => {
    this.wide = this.#window?.matches
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.#window = window.matchMedia(BESIDE)
    this.#window.addEventListener('change', this.#resized)
    this.#resized()
    this.#stop = watchChildren(this, () => {
      this.hasHead = hasSlotted(this, 'head')
      this.hasActions = hasSlotted(this, 'actions')
      this.hasSide = hasSlotted(this, 'side')
      this.hasMore = hasSlotted(this, 'more')
      this.hasTabs = hasSlotted(this, 'tabs')
    })
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#window?.removeEventListener('change', this.#resized)
    this.#stop?.()
  }

  protected override render(): TemplateResult {
    const filled = (seen: boolean | undefined, name: string) => slotFilled(seen, this.slots, name)
    const beside = this.wide !== false && !this.stacked
    const more = filled(this.hasMore, 'more')
    const inSide = more && beside
    const waits = this.sideWaits && !filled(this.hasSide, 'side')
    const side = filled(this.hasSide, 'side') || inSide || waits
    const unplaced = this.wide === undefined ? 'more unplaced' : 'more'
    return drawHalves({
      whole: 'page',
      pages: 'tabs',
      side: html`<aside class="side" part="side" aria-label=${this.sideLabel} aria-busy=${
        waits ? 'true' : nothing
      } ?hidden=${!side}><div class="stay"><slot name="side"></slot>${
        inSide ? html`<div class=${unplaced}><slot name="more"></slot></div>` : nothing
      }</div></aside>`,
      hasSide: side,
      light: html`<div class="light" part="body"><div part="main"><slot></slot></div></div>`,
      after:
        more && !beside
          ? html`<div class="side" part="more"><div class="more"><slot name="more"></slot></div></div>`
          : nothing,
      shown: name =>
        filled({ head: this.hasHead, actions: this.hasActions, tabs: this.hasTabs }[name], name)
    })
  }
}

define('st-split', StSplit)
