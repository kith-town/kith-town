// <st-sheet>: the one layout every character sheet shares, on every game site
// and for every reader. Each site draws it in its own style (through parts);
// what changes by game is what goes in the slots, never the layout.
//
//   <st-sheet>
//     <div slot="head">art, name, the one line under it</div>
//     <nav slot="pages"><a aria-current="page" href="…">Sheet</a> <a href="…/story/">Story</a> <a href="…/log/">Log</a></nav>
//     <div slot="actions">Read | Edit, one primary action, Share, ⋯</div>
//     <div slot="stats">base stats</div>
//     <div slot="stats">trackers … Undo Roll</div>
//     <div slot="bar">the stats in one line, Undo, Roll</div>
//     <div>…the page…</div>
//     <section slot="rail">At the table: the Party, on a campaign's sheet</section>
//   </st-sheet>
//
// - `head`, `pages` and `actions` share one band (part `top`): the pages sit to
//   the right of the name, never under it, and wrap under it only when the row
//   has no room. They are a sheet's own addresses (Sheet, Story, Log), so a site
//   puts links there, not tabs; the Sheet page shows everything you play with,
//   with no tabs inside it.
// - `stats` holds one or two rows of the site's own: base stats, then the
//   trackers you mark. Once they scroll out of view the host gets `compact` and
//   the `bar` slot sticks to the top of the screen (part `bar`).
// - The default slot is the page; `rail` sits beside it on a wide screen and
//   under it on a narrow one. A player's own sheet and the same character's
//   sheet in a campaign are one layout: the campaign's adds the Party (who else
//   is at the table) at the head of `rail`, and nothing else moves. A site puts
//   no Party on the player's own sheet. Set `--st-sheet-rail` to change its
//   width (17rem) and `--st-sheet-bar-top` to stick the bar below a site's own
//   sticky header.
// - `halves` draws the split view instead: `stats` becomes the side half, with
//   everything you mark in view the whole way down, `head` sits over it, and
//   `pages` sit in the header over the page. Off unless a site turns it on. The
//   side half is dark; a site sets its colours with `--st-side-ground`,
//   `--st-side-ink`, `--st-side-raised`, `--st-side-line` and their like (a
//   paper one with `--st-side-scheme: light` and its `--st-side-brand`), its width with `--st-side`
//   (22rem) and, under a sticky header, `--st-side-top`; one
//   taller than the window stops `--st-side-foot` (5.5rem, the stop sign's room)
//   above its foot. Below 60rem, and in a
//   place too narrow for two (a dialog), the halves stack: the name, the pages, the
//   side half, then the page. The `bar` folds in as usual, under pages that
//   stick (`--st-pages-stick: sticky`, on `--st-pages-ground`).
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define, hasSlotted, slotFilled, watchChildren } from './internal/element'
import { SideHeight, halvesStyles } from './internal/halves'
import { tokens } from './internal/styles'

export class StSheet extends StElement {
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
      /* Block flow, so the bar's holder and its mark sit exactly where the stat
         rows end whatever spacing a site gives the parts. */
      .sheet {
        display: block;
      }
      [part='stats'],
      .body {
        margin-block-start: var(--_space-3);
      }
      /* The name, then the pages to its right, then the actions at the far end. */
      .top {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--_space-3) var(--_space-5);
      }
      .top > [part='head'] {
        flex: 0 1 auto;
        min-inline-size: 0;
      }
      .top > [part='pages'] {
        flex: 1 1 auto;
        min-inline-size: 0;
      }
      .top > [part='actions'] {
        flex: 0 1 auto;
        min-inline-size: 0;
        margin-inline-start: auto;
      }
      [part='stats'] {
        display: grid;
        gap: var(--_space-2);
        min-inline-size: 0;
      }
      /* The bar takes no room in the flow: it hangs from a zero-height holder that
         sticks to the top, so showing it never moves the page under the reader. */
      .bar-holder {
        position: sticky;
        inset-block-start: calc(var(--st-sheet-bar-top, 0px) + var(--_pages, 0px));
        z-index: 5;
        block-size: 0;
      }
      .bar-mark {
        block-size: 0;
      }
      [part='bar'] {
        visibility: hidden;
      }
      :host([compact]) [part='bar'] {
        visibility: visible;
      }
      .body {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        gap: var(--_space-5);
      }
      .page,
      aside {
        display: grid;
        align-content: start;
        gap: var(--_space-4);
        min-inline-size: 0;
      }
      /* The sidebar pattern: the rail keeps its width beside the page until the
         page would drop under 65% of the row, then sits under it. */
      .page {
        flex: 999 1 0;
        min-inline-size: 65%;
      }
      aside {
        flex: 1 1 var(--st-sheet-rail, 17rem);
      }
    `,
    halvesStyles,
    css`
      [hidden] {
        display: none !important;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    slots: { type: String },
    railLabel: { type: String, attribute: 'rail-label' },
    halves: { type: Boolean, reflect: true },
    compact: { type: Boolean, reflect: true },
    hasHead: { state: true },
    hasPages: { state: true },
    hasActions: { state: true },
    hasStats: { state: true },
    hasBar: { state: true },
    hasRail: { state: true }
  }

  /** What a screen reader calls the rail, in the site's words. */
  declare railLabel: string
  /** The split view: `stats` as a side half that stays in view, `pages` in the header over the page. */
  declare halves: boolean
  /** Set while the stat rows are scrolled out of view: the bar shows. */
  declare compact: boolean
  /** On a server-rendered page, the slots it fills (`default` for the unnamed one); the Astro component sets it. */
  declare slots: string | undefined
  declare hasHead: boolean | undefined
  declare hasPages: boolean | undefined
  declare hasActions: boolean | undefined
  declare hasStats: boolean | undefined
  declare hasBar: boolean | undefined
  declare hasRail: boolean | undefined

  constructor() {
    super()
    this.railLabel = 'At the table'
    this.halves = false
    this.compact = false
    new SideHeight(this)
  }

  #stop: (() => void) | undefined
  #frame = 0
  #sizes: ResizeObserver | undefined
  /** Where scroll is heard: window, and each shadow root the sheet sits inside. */
  #heard: (Window | ShadowRoot)[] = []

  override connectedCallback(): void {
    super.connectedCallback()
    this.#stop = watchChildren(this, () => {
      this.hasHead = hasSlotted(this, 'head')
      this.hasPages = hasSlotted(this, 'pages')
      this.hasActions = hasSlotted(this, 'actions')
      this.hasStats = hasSlotted(this, 'stats')
      this.hasBar = hasSlotted(this, 'bar')
      this.hasRail = hasSlotted(this, 'rail')
    })
    if (typeof window === 'undefined') return
    // Capture: a page that scrolls inside a box fires scroll there, not on window. A box
    // inside a shadow root (a dialog's body) never reaches window, so its root listens too.
    this.#heard = [window]
    for (let root = this.getRootNode(); root instanceof ShadowRoot; root = root.host.getRootNode())
      this.#heard.push(root)
    for (const target of this.#heard)
      target.addEventListener('scroll', this.#onScroll, { capture: true, passive: true })
    window.addEventListener('resize', this.#onScroll, { passive: true })
    // Layout that moves the stat rows without a scroll: the page or the sheet changing size,
    // or the sheet being shown after it was hidden.
    if (typeof ResizeObserver !== 'undefined') {
      this.#sizes = new ResizeObserver(this.#onScroll)
      this.#sizes.observe(document.documentElement)
      this.#sizes.observe(this)
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#stop?.()
    for (const target of this.#heard)
      target.removeEventListener('scroll', this.#onScroll, { capture: true })
    this.#heard = []
    window.removeEventListener('resize', this.#onScroll)
    this.#sizes?.disconnect()
    this.#sizes = undefined
    cancelAnimationFrame(this.#frame)
  }

  protected override updated(): void {
    this.#check()
  }

  #onScroll = (): void => {
    cancelAnimationFrame(this.#frame)
    this.#frame = requestAnimationFrame(() => this.#check())
  }

  /**
   * Compact once the stat rows have gone up past the bar's line: the top of the
   * page's scroll box, or under a site's sticky header (`--st-sheet-bar-top`),
   * measured each time so a header that changes height is followed. Never without stat rows
   * or a bar,
   * and never while the sheet is not laid out (hidden in a closed tab or dialog).
   */
  #check(): void {
    const stats = this.renderRoot.querySelector<HTMLElement>('[part="stats"]')
    const holder = this.renderRoot.querySelector<HTMLElement>('.bar-holder')
    const mark = this.renderRoot.querySelector<HTMLElement>('.bar-mark')
    if (
      stats === null ||
      holder === null ||
      mark === null ||
      !this.isConnected ||
      !this.hasStats ||
      !this.hasBar
    ) {
      if (this.compact) this.compact = false
      return
    }
    // The mark stays where the holder would be if it did not stick: once the holder is
    // below its mark it has stuck at its line, wherever the page scrolls (window or a box).
    const box = stats.getBoundingClientRect()
    const line = holder.getBoundingClientRect().top
    const stuck = line - mark.getBoundingClientRect().top > 1
    // In the split view the side half is in view beside the page, so the bar has nothing to stand
    // in for; stacked, it folds in as ever.
    const side = this.renderRoot.querySelector('.side')?.getBoundingClientRect()
    const page = this.renderRoot.querySelector('.light')?.getBoundingClientRect()
    const beside = side !== undefined && page !== undefined && Math.abs(side.top - page.top) < 1
    // At the sheet's end the holder stops with it: hide the bar before it hangs over
    // what comes after the sheet (a footer).
    const bar = this.renderRoot.querySelector('[part="bar"]')?.getBoundingClientRect().height ?? 0
    const room = this.getBoundingClientRect().bottom - line >= bar
    const compact = (box.width > 0 || box.height > 0) && stuck && room && !beside
    if (compact !== this.compact) this.compact = compact
  }

  protected override render(): TemplateResult {
    const filled = (seen: boolean | undefined, name: string) => slotFilled(seen, this.slots, name)
    const rail = filled(this.hasRail, 'rail')
    const bar = filled(this.hasBar, 'bar')
    const stats = filled(this.hasStats, 'stats')
    const page = html`<div class="bar-holder" ?hidden=${!bar}><div part="bar" aria-hidden=${this.compact ? 'false' : 'true'} ?inert=${!this.compact}><slot name="bar"></slot></div></div>
      <div class="bar-mark" aria-hidden="true"></div>
      <div class="body ${rail ? 'has-rail' : ''}" part="body">
        <div class="page" part="page"><slot></slot></div>
        <aside part="rail" aria-label=${this.railLabel} ?hidden=${!rail}><slot name="rail"></slot></aside>
      </div>`
    if (this.halves)
      return html`<div class="halves ${stats ? 'has-side' : ''}" part="sheet">
        <div part="head" ?hidden=${!filled(this.hasHead, 'head')}><slot name="head"></slot></div>
        <div part="actions" ?hidden=${!filled(this.hasActions, 'actions')}><slot name="actions"></slot></div>
        <div part="pages" ?hidden=${!filled(this.hasPages, 'pages')}><slot name="pages"></slot></div>
        <div class="side" part="side" ?hidden=${!stats}><div class="stay" part="stats"><slot name="stats"></slot></div></div>
        <div class="light" part="light">${page}</div>
      </div>`
    return html`<div class="sheet" part="sheet">
      <div class="top" part="top">
        <div part="head" ?hidden=${!filled(this.hasHead, 'head')}><slot name="head"></slot></div>
        <div part="pages" ?hidden=${!filled(this.hasPages, 'pages')}><slot name="pages"></slot></div>
        <div part="actions" ?hidden=${!filled(this.hasActions, 'actions')}><slot name="actions"></slot></div>
      </div>
      <div part="stats" ?hidden=${!filled(this.hasStats, 'stats')}><slot name="stats"></slot></div>
      ${page}
    </div>`
  }
}

define('st-sheet', StSheet)
