// <st-tab>: one tab of an <st-tabs>, written in the page rather than drawn
// from a panel's label. Put them inside the tabs' <st-tab-list>, one per
// panel, in the panels' order: the nth tab shows the nth panel. With no
// panels at all, the tabs stand alone and the page shows its own regions,
// named by each tab's own `aria-controls`.
//
// A tab in the page is in the same tree as its panel, so the two name each
// other by id: the tab controls its panel (`aria-controls`) and the panel is
// labelled by its tab (`aria-labelledby`), which a screen reader follows. A
// tab drawn inside the tabs' shadow root cannot be named from the page. The
// ids are paired in the browser, when the tabs upgrade. Its
// content is the site's own: a label, a count, an icon. Each gets an id when
// it has none.
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, nextId } from './internal/element'
import { ringInside, tokens } from './internal/styles'

/** What a tab asks of the <st-tabs> around it (not imported, to keep the two modules apart). */
interface TabsOfTab {
  choose(tab: StTab): void
  key(event: KeyboardEvent, host: StElement): void
}

export class StTab extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: inline-flex;
        flex: none;
        align-items: center;
        justify-content: center;
        gap: var(--_space-2);
        min-block-size: var(--_tap);
        padding: 0 var(--_space-4);
        border-block-end: 3px solid transparent;
        color: var(--_ink-muted);
        font: 600 var(--_text-md) / 1.2 var(--_font-body);
        cursor: pointer;
        user-select: none;
      }
      :host(:hover) {
        color: var(--_ink);
      }
      :host([selected]) {
        color: var(--_ink);
        border-block-end-color: var(--_brand);
      }
      :host(:focus-visible) {
        ${ringInside}
      }
      /* The row's line is a colour high contrast drops: the picked tab keeps one there. */
      @media (forced-colors: active) {
        :host {
          border-block-end-color: Canvas;
        }
        :host([selected]) {
          border-block-end-color: Highlight;
        }
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    selected: { type: Boolean, reflect: true },
    reachable: { type: Boolean }
  }

  /** Whether its panel shows; set by the <st-tabs> around it. */
  declare selected: boolean
  /** Whether it is the row's one tab in the tab order (the selected one, or else the first); set by the tabs. */
  declare reachable: boolean
  /**
   * Set by the tabs once they pair it with a panel, or once they stand alone
   * with no panels. Until then it keeps the
   * state the server wrote, so a row whose tabs have not upgraded stays usable.
   */
  managed = false

  constructor() {
    super()
    this.selected = false
    this.reachable = false
    this.addEventListener('click', event => {
      // A press on a control inside the tab stays with that control.
      const from = event.target as Element | null
      const control = from === this ? null : from?.closest('a, button, input, select, textarea')
      if (control != null && this.contains(control)) return
      this.#tabs()?.choose(this)
    })
    this.addEventListener('keydown', event => {
      // Keys meant for a control inside the tab stay with it.
      if (event.target !== this) return
      const tabs = this.#tabs()
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        tabs?.choose(this)
        return
      }
      // Arrows, Home and End move along the row (the tabs do the moving).
      tabs?.key(event, this)
    })
  }

  #tabs(): TabsOfTab | null {
    const tabs = this.closest('st-tabs') as Partial<TabsOfTab> | null
    return tabs !== null && typeof tabs.choose === 'function' && typeof tabs.key === 'function'
      ? (tabs as TabsOfTab)
      : null
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.setAttribute('role', 'tab')
    if (this.id === '') this.id = nextId('st-tab')
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (!this.managed) return
    if (changed.has('selected'))
      this.setAttribute('aria-selected', this.selected ? 'true' : 'false')
    if (changed.has('selected') || changed.has('reachable'))
      this.tabIndex = this.selected || this.reachable ? 0 : -1
  }

  protected override render(): TemplateResult {
    return html`<slot></slot>`
  }
}

define('st-tab', StTab)
