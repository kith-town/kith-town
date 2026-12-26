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
// `label` names it, so give each row's its own. Parts: button, panel, list.
//
// `native` makes it a menu of the site's own making, in the site's look: the
// site writes its trigger (a button) in the `trigger` slot and its rows as
// children with `role="menuitem"` (or `menuitemradio` with `aria-checked`, and
// `role="separator"` between groups), each row doing what its click does:
//
//   <st-menu native label="More for Wren Ashby">
//     <button slot="trigger" type="button">⋯</button>
//     <div role="menuitem" tabindex="-1">Edit</div>
//   </st-menu>
//
// The element runs the menu-button pattern around them, as <st-account-menu
// native> does: the trigger's ARIA; Enter, Space or the arrows open it on a
// row, a click on the panel; the arrows, Home, End and typed letters move;
// choosing, Escape, Tab or a click outside close it (a row with
// `aria-disabled="true"` is reached but does nothing). The highlighted row
// carries `data-highlighted`. The panel is <st-popover>'s, in the top layer:
// `align` and `offset` place it, and `::part(panel)` is the site's to draw.
//
// Either way, `st-toggle` says with `{ open }` when the person opens or closes it.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, emit } from './internal/element'
import { MenuRows } from './internal/menu-rows'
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
      /* It draws only its panel, in the top layer: no room beside the site's trigger. */
      :host([native]) st-popover {
        position: absolute;
      }
      .rows {
        outline: none;
      }
      .list ::slotted(*) {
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
      .list ::slotted(:hover) {
        background: var(--_sunken);
      }
      .list ::slotted(:focus-visible) {
        ${ringInside}
      }
      .list ::slotted([data-danger]) {
        color: var(--_danger-ink);
      }
      .list ::slotted([hidden]) {
        display: none;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    open: { type: Boolean, reflect: true },
    label: { type: String },
    words: { type: String },
    native: { type: Boolean, reflect: true },
    align: { type: String },
    offset: { type: Number }
  }

  declare open: boolean
  /** The button's accessible name; begin it with `words`: "More for Wren Ashby". */
  declare label: string | undefined
  /** What the button shows. Defaults to "More". */
  declare words: string
  /** A menu of the site's own trigger (slot `trigger`) and `role="menuitem"` rows. */
  declare native: boolean
  /** Which edge of the button the list lines up with: `end` (the default), `start` or `center`. */
  declare align: 'start' | 'center' | 'end'
  /** The gap between the button and the list, in pixels. Defaults to 4. */
  declare offset: number

  /** The menu-button pattern, in `native`. */
  readonly #menu = new MenuRows(this, {
    panel: () => this.renderRoot.querySelector<HTMLElement>('.rows'),
    isOpen: () => this.open,
    set: open => this.#set(open),
    drawn: () => this.#drawn()
  })

  constructor() {
    super()
    this.open = false
    this.words = 'More'
    this.native = false
    this.align = 'end'
    this.offset = 4
    this.addEventListener('keydown', event =>
      this.native ? this.#menu.keydown(event) : this.#key(event)
    )
    this.addEventListener('click', event => this.native && this.#menu.clicked(event))
    this.addEventListener('keyup', event => this.native && this.#menu.keyup(event))
    // Before the item's own handler runs, so a dialog it opens finds the button to come back to.
    this.addEventListener(
      'click',
      event => (this.native ? this.#menu.picked(event) : this.#picked(event)),
      true
    )
  }

  /** Opens or closes it as the person asked, and says so. */
  #set(open: boolean): void {
    if (this.open === open) return
    this.open = open
    emit(this, 'st-toggle', { open }, false, false)
  }

  /** `native`: heard on the way down, so a page that stops the click still lets it close. */
  readonly #outside = (event: Event): void => {
    if (!this.native || event.composedPath().includes(this)) return
    // Once the click has done its work: a button of the page's own may have closed it itself.
    setTimeout(() => this.#set(false), 0)
  }

  override connectedCallback(): void {
    super.connectedCallback()
    // Moved while open: listen for outside clicks again.
    if (this.open) document.addEventListener('click', this.#outside, true)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    document.removeEventListener('click', this.#outside, true)
  }

  /** The panel shows once the menu and the popover have drawn. */
  async #drawn(): Promise<void> {
    await this.updateComplete
    await this.renderRoot.querySelector<StPopover>('st-popover')?.updateComplete
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('open')) {
      if (this.open) document.addEventListener('click', this.#outside, true)
      else document.removeEventListener('click', this.#outside, true)
    }
    if (!this.native) return
    const popover = this.renderRoot.querySelector<StPopover>('st-popover')
    if (popover !== null) popover.anchor = this.#menu.trigger ?? this
    this.#menu.wireTrigger()
    if (changed.has('open') && !this.open) this.#menu.highlight(undefined)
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
    this.#set(false)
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
      this.#set(true)
      void this.#drawn().then(() => items[next]?.focus())
    }
  }

  protected override render(): TemplateResult {
    if (this.native)
      return html`<slot name="trigger" @slotchange=${() => this.requestUpdate()}></slot
        ><st-popover
          exportparts="panel"
          align=${this.align}
          .offset=${this.offset}
          .open=${this.open}
          label=${this.label ?? nothing}
          ><div
            class="rows"
            part="list"
            role="menu"
            tabindex="-1"
            aria-label=${this.label ?? nothing}
            @pointermove=${this.#menu.pointermove}
            @pointerleave=${this.#menu.pointerleave}
          >
            <slot></slot></div
        ></st-popover>`
    return html`<st-popover
      exportparts="panel"
      align=${this.align}
      .offset=${this.offset}
      .open=${this.open}
      label=${this.label ?? this.words}
      @st-toggle=${(event: StToggleEvent) => {
        this.#set(event.detail.open)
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
      <div class="list" part="list"><slot></slot></div>
    </st-popover>`
  }
}

define('st-menu', StMenu)
