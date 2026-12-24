// <st-offline>: one line under a site's header while the browser is offline, and
// nothing at all otherwise. The words are the site's, in the slot, since what
// still works is the site's to say; it fires `st-connection` with `{ online }`
// as that changes, so the page can switch off what needs the network.
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, emit } from './internal/element'
import { tokens } from './internal/styles'

export type StConnectionEvent = CustomEvent<{ readonly online: boolean }>

export class StOffline extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: block;
      }
      p {
        margin: 0;
        padding: var(--_space-2) var(--_gutter);
        border-block-end: var(--_border) solid var(--_line);
        background: var(--_sunken);
        color: var(--_ink);
        font: 600 var(--_text-sm) / 1.4 var(--_font-body);
        text-align: center;
      }
      @media print {
        :host {
          display: none;
        }
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    offline: { type: Boolean, reflect: true }
  }

  /** Whether the line shows; the browser says so, and the element sets it. */
  declare offline: boolean

  constructor() {
    super()
    this.offline = false
  }

  readonly #look = (): void => {
    this.offline = !navigator.onLine
  }

  override connectedCallback(): void {
    super.connectedCallback()
    window.addEventListener('online', this.#look)
    window.addEventListener('offline', this.#look)
    this.#look()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    window.removeEventListener('online', this.#look)
    window.removeEventListener('offline', this.#look)
  }

  protected override updated(changed: PropertyValues<this>): void {
    const was = changed.get('offline')
    if (changed.has('offline') && was !== undefined)
      emit(this, 'st-connection', { online: !this.offline })
  }

  // The status is always there, so its words are read out when they come.
  protected override render(): TemplateResult {
    return html`<div role="status">${
      this.offline ? html`<p part="line"><slot>You’re offline.</slot></p>` : ''
    }</div>`
  }
}

define('st-offline', StOffline)
