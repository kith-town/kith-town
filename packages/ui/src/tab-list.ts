// <st-tab-list>: where the tab row of the <st-tabs> around it draws, when that
// is not above its panels (a page's header bar, beside other controls).
// `label` names the row; it falls back to the tabs'. Only the first list
// inside a tabs draws, once the tabs have found their panels.
//
// With <st-tab>s inside it, those are the tabs: it lays them out as the tab
// row, server-rendered too, and the tabs pair them with the panels in order.
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define } from './internal/element'
import { RowFade } from './internal/row-fade'
import { tokens } from './internal/styles'
import { StTabs, row, tabRow } from './tabs'

export class StTabList extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    row,
    css`
      :host {
        display: block;
      }
      [role='tablist'] {
        margin-block-end: 0;
      }
      ::slotted(st-tab) {
        flex: none;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    label: { type: String },
    written: { type: Boolean }
  }

  /** The tab row's accessible name. */
  declare label: string | undefined
  /**
   * It holds written <st-tab>s. Found from its children in the browser; a
   * server cannot see them, so the Astro wrapper sets it.
   */
  declare written: boolean

  readonly #more = new RowFade(this)

  constructor() {
    super()
    this.written = false
  }

  protected override updated(): void {
    const drawn = this.renderRoot.querySelector<HTMLElement>('[aria-selected="true"]')
    this.#more.show(drawn ?? this.querySelector<HTMLElement>('st-tab[selected]'))
  }

  #connected = false

  override connectedCallback(): void {
    super.connectedCallback()
    this.#connected = true
  }

  get #tabs(): StTabs | null {
    if (typeof this.closest !== 'function') return null
    const tabs = this.closest('st-tabs')
    return tabs instanceof StTabs ? tabs : null
  }

  /** Whether it holds written <st-tab>s rather than drawing tabs from the panels' labels. */
  get #written(): boolean {
    // A server never connects it and cannot see its children: it goes by the flag the wrapper sets.
    if (!this.#connected || typeof this.children === 'undefined') return this.written
    return this.querySelector('st-tab') !== null
  }

  protected override render(): TemplateResult | string {
    if (this.#written) {
      const tabs = this.#tabs
      // Only the tabs' own list draws, as below; until the tabs have looked, it shows what it holds.
      if (tabs !== null && tabs.list !== undefined && tabs.list !== this) return ''
      // Each written tab takes its own arrow keys.
      return html`<div role="tablist" part="tablist" aria-label=${this.label ?? tabs?.label ?? 'Sections'}><slot></slot></div>`
    }
    const tabs = this.#tabs
    // Only the tabs' own list draws (the first inside it), and only once it has panels.
    if (tabs === null || tabs.list !== this || tabs.panels.length === 0) return ''
    return tabRow(tabs, this.label ?? tabs.label, this)
  }
}

define('st-tab-list', StTabList)
