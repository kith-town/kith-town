// <st-tabs>: switches between its <st-tab-panel>s. It draws one tab per panel
// from the panel's `label`; arrow keys, Home and End move between tabs (the
// tablist pattern), and choosing one fires `st-change` with `{ index, label }`.
// The tabs are drawn in the browser; a server-rendered page shows the
// `selected` panel until then.
//
// The panels may sit anywhere inside it, not only as children. To put the tab
// row somewhere else inside it (in a page's header bar, beside other
// controls), place an <st-tab-list> there: the tabs draw in it instead of
// above the panels.
//
// Or write the tabs yourself, as <st-tab>s inside that <st-tab-list>, one per
// panel in the panels' order: they stay in the page, so each tab and its
// panel name each other by id (`aria-controls`, `aria-labelledby`, set once
// the script runs), which a tab drawn in a shadow root cannot do, and a
// server-rendered page shows them before any script runs.
//
// Written tabs with no <st-tab-panel> at all stand alone: the page draws and
// shows its own regions (a layout whose panes are columns on a wide screen),
// so each tab keeps the `aria-controls` the page gave it, and the tabs only
// keep `selected`, the tab order and the keyboard.
import { css, html } from 'lit'
import type {
  CSSResult,
  CSSResultGroup,
  PropertyDeclarations,
  PropertyValues,
  TemplateResult
} from 'lit'
import { StElement, define, emit, watchChildren } from './internal/element'
import { RowFade } from './internal/row-fade'
import { ringInside, tokens } from './internal/styles'
import type { StTab } from './tab'
import { nextId } from './internal/element'
import type { StTabList } from './tab-list'
import type { StTabPanel } from './tab-panel'
import './tab'
import './tab-panel'

export type StTabsChangeEvent = CustomEvent<{ readonly index: number; readonly label: string }>

/** The tab row's look, shared with <st-tab-list>. */
export const row: CSSResult = css`
      [role='tablist'] {
        display: flex;
        gap: var(--_space-1);
        overflow-x: auto;
        border-block-end: var(--_border) solid var(--_line);
        margin-block-end: var(--_space-4);
        scrollbar-width: none;
      }
      [data-more-before] {
        --_before: 32px;
      }
      [data-more-after] {
        --_after: 32px;
      }
      :is([data-more-before], [data-more-after]) {
        mask-image: linear-gradient(
          to right,
          transparent,
          black var(--_before, 0px),
          black calc(100% - var(--_after, 0px)),
          transparent
        );
      }
      [role='tab'] {
        flex: none;
        min-block-size: var(--_tap);
        padding: 0 var(--_space-4);
        border: 0;
        border-block-end: 3px solid transparent;
        background: none;
        color: var(--_ink-muted);
        font: 600 var(--_text-md) / 1.2 var(--_font-body);
        cursor: pointer;
      }
      [role='tab']:hover {
        color: var(--_ink);
      }
      [role='tab'][aria-selected='true'] {
        color: var(--_ink);
        border-block-end-color: var(--_brand);
      }
      [role='tab']:focus-visible {
        ${ringInside}
      }
      @media (forced-colors: active) {
        [role='tab'] {
          border-block-end-color: Canvas;
        }
        [role='tab'][aria-selected='true'] {
          border-block-end-color: Highlight;
        }
      }
    `

/** The tab row: one tab per panel of `tabs`. */
export function tabRow(tabs: StTabs, label: string | undefined, host: StElement): TemplateResult {
  return html`<div
    role="tablist"
    part="tablist"
    aria-label=${label ?? 'Sections'}
    @keydown=${(event: KeyboardEvent) => tabs.key(event, host)}
  >
    ${tabs.panels.map(
      (panel, index) =>
        html`<button
          role="tab"
          part="tab"
          type="button"
          data-index=${index}
          aria-selected=${index === tabs.selected ? 'true' : 'false'}
          tabindex=${index === tabs.selected ? 0 : -1}
          @click=${() => tabs.select(index)}
        >${panel.label || panel.getAttribute('label')}</button>`
    )}
  </div>`
}

/** Panels the tabs labelled with a written tab, so they can take their own label back. */
const labelled = new WeakSet<StTabPanel>()
/** Written tabs paired with a panel: by which tabs, and the `aria-controls` the page gave them. */
const paired = new WeakMap<
  StTab,
  { readonly owner: StTabs; readonly controls: string | null; readonly panel: string }
>()

/**
 * The elements an <st-tabs> drives, which this module defines (the row is
 * only read, and draws itself whenever it upgrades).
 */
const PARTS = ['st-tab', 'st-tab-panel'] as const

export class StTabs extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    row,
    css`
      :host {
        display: block;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    selected: { type: Number },
    label: { type: String },
    panels: { state: true },
    tabs: { state: true }
  }

  /** The index of the panel that shows (of the tab, when written tabs stand alone). */
  declare selected: number
  /** The tablist's accessible name. */
  declare label: string | undefined
  declare panels: readonly StTabPanel[]
  /** The <st-tab>s written in its <st-tab-list>, if any: the nth shows the nth panel. */
  declare tabs: readonly StTab[]

  readonly #more = new RowFade(this)

  constructor() {
    super()
    this.selected = 0
    this.panels = []
    this.tabs = []
  }

  #stop: (() => void) | undefined

  override connectedCallback(): void {
    super.connectedCallback()
    this.#stop = watchChildren(this, () => this.#collect())
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#stop?.()
    // Its tabs may move on: give them back the page's aria-controls, and
    // collect afresh if it comes back.
    for (const tab of this.tabs) this.#unpair(tab)
    this.tabs = []
    this.panels = []
  }

  /** The <st-tab-list> inside this element that draws its tabs, if there is one (read-only: the element keeps it). */
  list: StTabList | undefined

  /** Its own descendants of `name`, not those of an <st-tabs> inside it. */
  #own<T extends Element>(name: string): T[] {
    return [...this.querySelectorAll<T>(name)].filter(el => el.closest('st-tabs') === this)
  }

  /** Set while it waits for its parts to be defined, so it waits once. */
  #waiting: Promise<void> | undefined

  #collect(): void {
    // A page that loads the kit after drawing its tabs can have this element
    // upgrade before its tabs or panels do (a bundle may define it first): it
    // waits for them, then collects.
    const waiting = PARTS.filter(
      name => customElements.get(name) === undefined && this.querySelector(name) !== null
    )
    if (waiting.length > 0) {
      this.#waiting ??= Promise.all(waiting.map(name => customElements.whenDefined(name))).then(
        () => {
          this.#waiting = undefined
          if (this.isConnected) this.#collect()
        }
      )
      return
    }
    const list = this.#own<StTabList>('st-tab-list')[0]
    if (list !== this.list) {
      this.list = list
      this.requestUpdate()
    }
    const tabs =
      list === undefined
        ? []
        : [...list.querySelectorAll<StTab>('st-tab')].filter(tab => tab.closest('st-tabs') === this)
    const panels = this.#own<StTabPanel>('st-tab-panel')
    const sameTabs =
      tabs.length === this.tabs.length && tabs.every((tab, i) => tab === this.tabs[i])
    if (
      sameTabs &&
      panels.length === this.panels.length &&
      panels.every((panel, i) => panel === this.panels[i])
    )
      return
    for (const dropped of this.tabs)
      if (!tabs.includes(dropped)) {
        this.#unpair(dropped)
        dropped.selected = false
        dropped.reachable = false
      }
    this.tabs = tabs
    this.panels = panels
    // The first marked panel, or else the first marked written tab.
    const markedPanel = this.panels.findIndex(panel => panel.hasAttribute('selected'))
    const marked =
      markedPanel >= 0 ? markedPanel : this.tabs.findIndex(tab => tab.hasAttribute('selected'))
    if (marked >= 0 && !this.hasAttribute('selected')) this.selected = marked
    this.#sync()
  }

  /** Gives a tab this element paired with a panel back the `aria-controls` the page gave it. */
  #unpair(tab: StTab): void {
    const pairing = paired.get(tab)
    if (pairing?.owner !== this) return
    paired.delete(tab)
    // The page has since written its own: keep that.
    if (tab.getAttribute('aria-controls') !== pairing.panel) return
    if (pairing.controls === null) tab.removeAttribute('aria-controls')
    else tab.setAttribute('aria-controls', pairing.controls)
  }

  /** Written tabs and no panels: the page shows its own regions. */
  get #standalone(): boolean {
    return this.panels.length === 0 && this.tabs.length > 0
  }

  /** How many tabs can be chosen. */
  get #count(): number {
    if (this.#standalone) return this.tabs.length
    return this.tabs.length > 0
      ? Math.min(this.tabs.length, this.panels.length)
      : this.panels.length
  }

  #sync(): void {
    // One written tab is always in the tab order: the selected one, or else the first.
    const reachable = this.selected >= 0 && this.selected < this.#count ? this.selected : 0
    if (this.#standalone) {
      this.tabs.forEach((tab, index) => {
        if (!tab.managed) {
          tab.managed = true
          tab.requestUpdate('selected')
          tab.requestUpdate('reachable')
        }
        // Its `aria-controls` is the page's.
        this.#unpair(tab)
        tab.selected = index === this.selected
        tab.reachable = index === reachable
      })
      return
    }
    this.tabs.forEach((tab, index) => {
      if (!tab.managed) {
        // From now on the tab writes its own state.
        tab.managed = true
        tab.requestUpdate('selected')
        tab.requestUpdate('reachable')
      }
      tab.reachable = index === reachable
      // A tab with no panel is never the selected one, and controls nothing.
      if (index >= this.panels.length) {
        tab.selected = false
        this.#unpair(tab)
      }
    })
    this.panels.forEach((panel, index) => {
      panel.selected = index === this.selected
      const tab = this.tabs[index]
      if (tab === undefined) {
        // No written tab (any more): the panel names itself again.
        if (labelled.has(panel)) {
          labelled.delete(panel)
          panel.removeAttribute('aria-labelledby')
          if (panel.label) panel.setAttribute('aria-label', panel.label)
          else panel.removeAttribute('aria-label')
        }
        return
      }
      tab.selected = index === this.selected
      // Written tabs and their panels name each other, in the page's own tree.
      if (tab.id === '') tab.id = nextId('st-tab')
      if (panel.id === '') panel.id = nextId('st-tab-panel')
      const pairing = paired.get(tab)
      const current = tab.getAttribute('aria-controls')
      paired.set(tab, {
        owner: this,
        // What the page gave it, unless what is there is a pairing's own.
        controls: pairing !== undefined && current === pairing.panel ? pairing.controls : current,
        panel: panel.id
      })
      tab.setAttribute('aria-controls', panel.id)
      panel.setAttribute('aria-labelledby', tab.id)
      panel.removeAttribute('aria-label')
      labelled.add(panel)
    })
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('selected')) this.#sync()
    const picked = this.renderRoot.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
    if (changed.has('selected')) this.#more.show(picked)
    // A row not upgraded yet draws itself when it is.
    if (typeof this.list?.requestUpdate === 'function') this.list.requestUpdate()
  }

  /** Shows panel `index` (selects tab `index`, standing alone) and fires `st-change`, as choosing its tab does. */
  select(index: number): void {
    // A panel shows whether or not it has a written tab; standalone tabs have no panels.
    const choosable = this.#standalone ? index < this.tabs.length : this.panels[index] !== undefined
    if (index < 0 || !choosable || index === this.selected) return
    this.selected = index
    const label = this.panels[index]?.label || (this.tabs[index]?.textContent ?? '').trim()
    emit(this, 'st-change', { index, label })
  }

  /** Shows the panel of a written <st-tab> (called by the tab itself when pressed). */
  choose(tab: StTab): void {
    const index = this.tabs.indexOf(tab)
    if (index >= 0) this.select(index)
  }

  /** Moves between tabs from the keyboard, in the tab row drawn by `host` (called by the row itself). */
  key(event: KeyboardEvent, host: StElement): void {
    const last = this.#count - 1
    const moves: Record<string, number> = {
      ArrowRight: this.selected >= last ? 0 : this.selected + 1,
      ArrowLeft: this.selected <= 0 ? last : this.selected - 1,
      Home: 0,
      End: last
    }
    const next = moves[event.key]
    if (next === undefined || last < 0) return
    event.preventDefault()
    this.select(next)
    const written = this.tabs[next]
    if (written !== undefined) {
      written.focus()
      return
    }
    void this.updateComplete
      .then(() => host.updateComplete)
      .then(() => {
        host.renderRoot.querySelector<HTMLElement>(`[data-index="${next}"]`)?.focus()
      })
  }

  protected override render(): TemplateResult {
    // No panels yet (server-rendered, or before they are found): no empty row.
    const own = this.list === undefined && this.panels.length > 0
    return html`${own ? tabRow(this, this.label, this) : ''}<slot></slot>`
  }
}

define('st-tabs', StTabs)
