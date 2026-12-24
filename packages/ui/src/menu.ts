// <st-menu>: a row's other actions behind one "More" button. The site's own
// buttons and links go inside, the one that takes something away last, marked
// `data-danger`:
//
//   <st-menu label="More for Wren Ashby">
//     <button type="button">Edit</button>
//     <a href="/print/">Print</a>
//     <button type="button" data-danger>Remove</button>
//   </st-menu>
//
// Up, down, Home and End move among them; pressing one closes the menu and the
// button has the focus again. `words` says what the button shows ("More");
// `label` names it, so give each row's its own. Parts: button, list.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define } from './internal/element'
import { ringInside, tokens } from './internal/styles'
import type { StPopover, StToggleEvent } from './popover'
import './popover'

const ITEMS = 'button:not([disabled]), a[href]'

export class StMenu extends StElement {
  // Focus given back to the menu goes to its button.
  static override shadowRootOptions: ShadowRootInit = { mode: 'open', delegatesFocus: true }

  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: inline-block;
      }
      .button {
        min-inline-size: var(--_tap);
        min-block-size: var(--_tap);
        padding: 0 var(--_space-3);
        border: var(--_border) solid var(--_line-strong);
        border-radius: var(--_radius);
        background: transparent;
        color: var(--_ink);
        font: 600 var(--_text-sm) / 1.2 var(--_font-body);
        white-space: nowrap;
        cursor: pointer;
      }
      .button:hover,
      .button[aria-expanded='true'] {
        background: var(--_sunken);
      }
      st-popover::part(panel) {
        padding: var(--_space-1);
      }
      ::slotted(*) {
        display: flex;
        align-items: center;
        box-sizing: border-box;
        inline-size: 100%;
        min-block-size: var(--_tap);
        padding: var(--_space-2) var(--_space-3);
        border: 0;
        border-radius: var(--_radius);
        background: none;
        color: var(--_ink);
        font: var(--_text-md) / 1.3 var(--_font-body);
        text-align: start;
        text-decoration: none;
        cursor: pointer;
      }
      ::slotted(:hover) {
        background: var(--_sunken);
      }
      ::slotted(:focus-visible) {
        ${ringInside}
      }
      ::slotted([data-danger]) {
        color: var(--_danger-ink);
      }
      ::slotted([hidden]) {
        display: none;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    open: { type: Boolean, reflect: true },
    label: { type: String },
    words: { type: String }
  }

  declare open: boolean
  /** The button's accessible name; begin it with `words`: "More for Wren Ashby". */
  declare label: string | undefined
  /** What the button shows. Defaults to "More". */
  declare words: string

  constructor() {
    super()
    this.open = false
    this.words = 'More'
    this.addEventListener('keydown', this.#key)
    // Before the item's own handler runs, so a dialog it opens finds the button to come back to.
    this.addEventListener('click', this.#picked, true)
  }

  get #items(): HTMLElement[] {
    return [...this.querySelectorAll<HTMLElement>(ITEMS)].filter(item => !item.hidden)
  }

  get #button(): HTMLButtonElement | null {
    return this.renderRoot.querySelector('.button')
  }

  readonly #picked = (event: Event): void => {
    const target = event.target
    const item = this.#items.find(each => target instanceof Node && each.contains(target))
    // An item that is off (`aria-disabled`) leaves the menu as it is.
    if (item === undefined || item.getAttribute('aria-disabled') === 'true') return
    this.#button?.focus()
    this.open = false
  }

  readonly #key = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      if (!this.open || (event.key !== 'Home' && event.key !== 'End')) return
    }
    event.preventDefault()
    const items = this.#items
    const at = items.indexOf(event.target as HTMLElement)
    const last = items.length - 1
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? last
          : event.key === 'ArrowDown'
            ? at === last
              ? 0
              : at + 1
            : at <= 0
              ? last
              : at - 1
    if (this.open) items[next]?.focus()
    else {
      this.open = true
      // The panel shows once it and the popover have drawn.
      void this.updateComplete
        .then(() => this.renderRoot.querySelector<StPopover>('st-popover')?.updateComplete)
        .then(() => items[next]?.focus())
    }
  }

  protected override render(): TemplateResult {
    return html`<st-popover
      align="end"
      .open=${this.open}
      label=${this.label ?? this.words}
      @st-toggle=${(event: StToggleEvent) => {
        this.open = event.detail.open
      }}
    >
      <button
        slot="trigger"
        class="button"
        part="button"
        type="button"
        aria-label=${this.label ?? nothing}
        aria-expanded=${String(this.open)}
      >
        ${this.words}
      </button>
      <div part="list"><slot></slot></div>
    </st-popover>`
  }
}

define('st-menu', StMenu)
