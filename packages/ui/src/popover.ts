// <st-popover>: a panel that opens from a trigger, such as a filter menu or a
// term's definition. The trigger goes in the `trigger` slot (a button); the
// panel's content in the default slot. Click the trigger to toggle, Escape or
// a click outside to close. Fires `st-toggle` with `{ open }`.
//
// Once script runs, the panel opens in the top layer (a manual popover) placed
// beside its trigger, so a card with `overflow: hidden` or a lower stacking
// context never clips or covers it: `side` and `align` say where, and it flips
// to the other side when there is no room; `offset` is its gap there. It
// follows the trigger as the page moves, and hides while the trigger is out of
// sight. `hover` also opens it while the pointer is on the trigger or the
// panel. Parts: panel, arrow (with `arrow`).
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, emit } from './internal/element'
import { deepActive } from './internal/modal'
import { tokens } from './internal/styles'

export type StToggleEvent = CustomEvent<{ readonly open: boolean }>

/** What can trigger the panel: a control, or a kit button. */
const CONTROL = 'button, a[href], [tabindex], st-button'

/** How close the panel may come to the viewport's edge, in pixels. */
const EDGE = 5

/** How long a hover-opened panel waits after the pointer leaves, so it can cross to the panel. */
const LEAVE_MS = 120

export class StPopover extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        position: relative;
        display: inline-block;
      }
      .panel {
        position: absolute;
        inset-block-start: calc(100% + var(--_space-1));
        inset-inline-start: 0;
        z-index: 20;
        min-inline-size: 12rem;
        max-inline-size: min(24rem, 100vw - 2 * var(--_space-4));
        padding: var(--_space-3);
        border: var(--_border) solid var(--_line);
        border-radius: var(--_radius-lg);
        background: var(--_raised);
        color: var(--_ink);
        box-shadow: var(--_shadow);
      }
      :host([align='end']) .panel {
        inset-inline: auto 0;
      }
      :host([align='center']) .panel {
        inset-inline: auto;
        left: 50%;
        translate: -50% 0;
      }
      :host([side='top']) .panel {
        inset-block: auto calc(100% + var(--_space-1));
      }
      .panel[hidden] {
        display: none;
      }
      /* In the top layer, placed by script beside the trigger. */
      .panel:popover-open,
      :host([align]) .panel:popover-open,
      :host([side]) .panel:popover-open {
        position: fixed;
        inset: auto;
        margin: 0;
        overflow: visible;
        translate: none;
      }
      /* Taller than the window: it scrolls inside. */
      .panel[data-tall]:popover-open {
        overflow: auto;
      }
      .panel:not([popover]) .arrow,
      .panel[data-tall] .arrow,
      .panel[data-clamped] .arrow {
        display: none;
      }
      .arrow {
        position: absolute;
        left: var(--_arrow-x, 50%);
        inline-size: 8px;
        block-size: 8px;
        background: inherit;
        translate: -50% 0;
        rotate: 45deg;
      }
      .panel:not([data-side='bottom']) .arrow {
        inset-block-end: -4px;
      }
      .panel[data-side='bottom'] .arrow {
        inset-block-start: -4px;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    open: { type: Boolean, reflect: true },
    side: { type: String, reflect: true },
    align: { type: String, reflect: true },
    offset: { type: Number },
    hover: { type: Boolean },
    arrow: { type: Boolean },
    label: { type: String },
    anchor: { attribute: false },
    live: { state: true }
  }

  declare open: boolean
  /** Which side of the trigger the panel opens on: `bottom` (the default) or `top`. It flips when there is no room. */
  declare side: 'bottom' | 'top'
  /** Which edge of the trigger the panel lines up with: `start` (the default), `center` or `end`. */
  declare align: 'start' | 'center' | 'end'
  /** The gap between the trigger and the panel, in pixels. Defaults to 4. */
  declare offset: number
  /** Opens while the pointer is on the trigger or the panel, too. A click keeps it open. */
  declare hover: boolean
  /** Draws a pointer from the panel to its trigger. */
  declare arrow: boolean
  /** The panel's accessible name. */
  declare label: string | undefined
  /**
   * What the panel stands beside, for an element that opens and closes it by itself
   * (`<st-menu native>`): the popover then only places the panel, and hears no click or Escape.
   */
  declare anchor: HTMLElement | undefined
  /** Script runs: the panel goes in the top layer. Server-rendered, it shows in place. */
  declare live: boolean

  /** Whether the panel opened under the pointer (and so closes when it leaves). */
  #byHover = false
  /** A click closed it under the pointer: hovering opens it again only once the pointer has left. */
  #hoverSpent = false
  /** The pointer is over the trigger or the panel. */
  #pointerIn = false
  /** The change of `open` under way comes from the pointer, not from the page setting it. */
  #fromHover = false
  /** A placement waiting for the next frame. */
  #frame: number | undefined
  /** The pointer left: the panel closes after a moment, so the pointer can cross the gap to it. */
  #leaving: ReturnType<typeof setTimeout> | undefined

  /** Escape closes a panel the pointer opened even when focus is elsewhere (WCAG 1.4.13). */
  readonly #escape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.defaultPrevented || !this.open || !this.#byHover) return
    if (event.composedPath().includes(this)) return
    // Taken when pressed in the dialog it stands in, so that dialog does not
    // also close on it; any other press is left for its own handlers.
    const dialog = openDialogAround(this)
    if (dialog !== null && openDialogIn(event.composedPath()) === dialog) event.preventDefault()
    this.toggle(false)
    if (this.#pointerIn) this.#hoverSpent = true
  }

  readonly #outside = (event: Event): void => {
    if (this.anchor === undefined && !event.composedPath().includes(this)) this.toggle(false)
  }

  /** While open in the top layer, the panel follows its trigger every frame it moves or resizes. */
  readonly #follow = (): void => {
    this.#frame = requestAnimationFrame(this.#follow)
    const panel = this.#panel
    if (!this.open || panel === null || !this.#inTopLayer(panel)) return
    const anchor = boxOf(this.anchor ?? this.#trigger() ?? this)
    const box = panel.getBoundingClientRect()
    const key = [
      anchor?.left,
      anchor?.top,
      anchor?.width,
      anchor?.height,
      box.width,
      box.height,
      window.innerWidth,
      window.innerHeight,
      this.#seen
    ].join()
    if (key === this.#last) return
    this.#last = key
    this.#place(panel)
  }

  /** The last geometry the panel was placed for. */
  #last = ''
  /** Whether the trigger shows: not clipped by a scrolling card or out of the window. */
  #seen = true
  /** Watches whether the trigger shows. */
  #sight: IntersectionObserver | undefined
  /** The element the sight watches. */
  #watched: Element | undefined

  constructor() {
    super()
    this.open = false
    this.side = 'bottom'
    this.align = 'start'
    this.offset = 4
    this.hover = false
    this.arrow = false
    this.live = false
    this.addEventListener('click', event => {
      const trigger = this.#trigger()
      if (trigger === undefined || !event.composedPath().includes(trigger)) return
      // A pointer click on a panel the pointer opened keeps it open rather than
      // closing it; a key (Enter, Space: a click with no detail) toggles as ever.
      if (this.open && this.#byHover && event instanceof MouseEvent && event.detail > 0) {
        this.#byHover = false
        clearTimeout(this.#leaving)
        return
      }
      this.toggle()
      if (!this.open && this.hover && this.#pointerIn) this.#hoverSpent = true
    })
    this.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.open && this.anchor === undefined) {
        // preventDefault, too, so a dialog around it stays open.
        event.preventDefault()
        event.stopPropagation()
        this.toggle(false)
        if (this.hover && this.#pointerIn) this.#hoverSpent = true
        this.#trigger()?.focus()
      }
    })
    this.addEventListener('focusout', event => {
      // Focus left a panel the pointer opened, and the pointer is gone too.
      const to = event.relatedTarget
      if (to instanceof Node && (this.contains(to) || this.renderRoot.contains(to))) return
      if (this.open && this.#byHover && !this.#pointerIn) this.toggle(false)
    })
    this.addEventListener('mouseover', () => {
      this.#pointerIn = true
      clearTimeout(this.#leaving)
      if (!this.hover || this.open || this.#hoverSpent) return
      this.#fromHover = true
      this.toggle(true)
      this.#byHover = true
    })
    this.addEventListener('mouseout', event => {
      const to = event.relatedTarget
      if (to instanceof Node && (this.contains(to) || this.renderRoot.contains(to))) return
      this.#pointerIn = false
      this.#hoverSpent = false
      if (!this.hover || !this.open || !this.#byHover) return
      clearTimeout(this.#leaving)
      this.#leaving = setTimeout(() => {
        // Keyboard focus inside keeps it: closing would drop the focus on the page.
        if (this.#byHover && !this.#focusInPanel()) this.toggle(false)
      }, LEAVE_MS)
    })
  }

  /** The control in the `trigger` slot: the slotted element, or the first control inside it (an Astro wrapper's slot holder). */
  #trigger(): HTMLElement | undefined {
    const slotted = [...this.children].find(child => child.getAttribute('slot') === 'trigger')
    if (!(slotted instanceof HTMLElement)) return undefined
    const control = slotted.matches(CONTROL)
      ? slotted
      : (slotted.querySelector<HTMLElement>(CONTROL) ?? slotted)
    // A native st-button draws nothing: the site's own control inside it is the trigger.
    // Read the attribute: a site that never loads st-button's code still marks it native.
    if (control.localName === 'st-button' && control.hasAttribute('native')) {
      const own =
        control.querySelector<HTMLElement>('button, a[href], [tabindex]') ??
        control.firstElementChild
      return own instanceof HTMLElement ? own : control
    }
    return control
  }

  get #panel(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>('.panel')
  }

  #inTopLayer(panel: HTMLElement): boolean {
    try {
      return panel.matches(':popover-open')
    } catch {
      return false
    }
  }

  /** Opens, closes (`force`) or flips the panel, and fires `st-toggle` when that changes it. */
  toggle(force?: boolean): void {
    const next = force ?? !this.open
    if (next === this.open) return
    this.open = next
    this.#byHover = false
    emit(this, 'st-toggle', { open: next }, false, false)
  }

  override connectedCallback(): void {
    super.connectedCallback()
    // Script runs (a server render never connects) where popovers exist: the
    // panel opens in the top layer. Elsewhere it shows in place.
    this.live = typeof HTMLElement.prototype.showPopover === 'function'
    // Moved while open: the move took the panel out of the top layer, so show it again.
    if (this.open && this.hasUpdated) {
      this.#listen(true)
      this.requestUpdate()
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    clearTimeout(this.#leaving)
    // A panel the pointer opened goes when its trigger does: nothing would close it after.
    if (this.#byHover) this.toggle(false)
    this.#pointerIn = false
    this.#hoverSpent = false
    this.#byHover = false
    this.#listen(false)
  }

  #listen(on: boolean): void {
    document.removeEventListener('click', this.#outside)
    document.removeEventListener('keydown', this.#escape)
    if (this.#frame !== undefined) cancelAnimationFrame(this.#frame)
    this.#frame = undefined
    this.#sight?.disconnect()
    this.#watched = undefined
    this.#last = ''
    this.#seen = true
    if (!on) return
    document.addEventListener('click', this.#outside)
    // Bubbling, so a handler on the way (a listbox closing) can take the key
    // first; a dialog around it listens on the window, after this.
    document.addEventListener('keydown', this.#escape)
    // Only a panel in the top layer needs following; in place, it moves with the page.
    if (this.live && typeof requestAnimationFrame === 'function') {
      this.#frame = requestAnimationFrame(this.#follow)
    }
  }

  /** Focus is on something in the panel (not on the trigger). */
  #focusInPanel(): boolean {
    const panel = this.#panel
    // Up from the focused element the way the page is drawn, through slots and
    // shadow roots: `<st-menu>` passes the site's own items on through its slot.
    let at: Node | null = deepActive()
    while (at !== null && at !== panel)
      at =
        (at instanceof Element && at.assignedSlot) ||
        at.parentNode ||
        ((at as ShadowRoot).host ?? null)
    return at !== null
  }

  /** Watches the element the trigger lays out as, for whether it shows. */
  #watch(element: Element | undefined): void {
    if (element === this.#watched || typeof IntersectionObserver !== 'function') return
    this.#sight ??= new IntersectionObserver(entries => {
      const entry = entries[entries.length - 1]
      if (entry !== undefined) this.#seen = entry.isIntersecting
    })
    this.#sight.disconnect()
    this.#watched = element
    this.#seen = true
    if (element !== undefined) this.#sight.observe(element)
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    // The page opened or closed it: whatever the pointer did before no longer holds it.
    // `hover` turned off under a panel the pointer opened: it closes, as leaving would have.
    if (changed.has('hover') && !this.hover && this.#byHover && this.open) {
      clearTimeout(this.#leaving)
      this.open = false
      emit(this, 'st-toggle', { open: false }, false, false)
    }
    if ((changed.has('open') && !this.#fromHover) || !this.open || !this.hover) {
      this.#byHover = false
    }
    this.#fromHover = false
  }

  protected override updated(changed: PropertyValues<this>): void {
    const trigger = this.#trigger()
    // An <st-button> puts it on the real button inside its shadow root.
    if (trigger?.localName === 'st-button') Reflect.set(trigger, 'expanded', this.open)
    else trigger?.setAttribute('aria-expanded', String(this.open))
    const panel = this.#panel
    if (changed.has('open')) this.#listen(this.open && this.isConnected)
    if (panel?.hasAttribute('popover') && typeof panel.showPopover === 'function') {
      if (this.open && this.isConnected && !this.#inTopLayer(panel)) panel.showPopover()
      else if (!this.open && this.#inTopLayer(panel)) panel.hidePopover()
    }
    if (this.open && panel !== null && this.#inTopLayer(panel)) this.#place(panel)
  }

  /** Puts the panel beside the trigger on its side, flipped if there is no room there, inside the viewport. */
  #place(panel: HTMLElement): void {
    const anchored = boxedOf(this.anchor ?? this.#trigger() ?? this)
    this.#watch(anchored)
    const anchor = anchored?.getBoundingClientRect()
    // The page's own box, without a classic scrollbar.
    const standards = document.compatMode === 'CSS1Compat'
    const width = (standards && document.documentElement.clientWidth) || window.innerWidth
    const height = (standards && document.documentElement.clientHeight) || window.innerHeight
    // The trigger is hidden (a tab switched, a section closed) or scrolled out
    // of sight (the window, or a scrolling card): the panel hides with it,
    // still open, and shows again beside it when it comes back. Not while the
    // reader works in it: hiding it would drop their focus on the page.
    const gone = anchor === undefined || anchor.bottom < 0 || anchor.top > height || !this.#seen
    if (gone && !this.#focusInPanel()) {
      panel.style.visibility = 'hidden'
      return
    }
    if (anchor === undefined) return
    panel.style.visibility = ''
    // Measured from the corner, so the room left where it last stood does not squeeze it.
    panel.style.top = '0px'
    panel.style.left = '0px'
    const most = height - 2 * EDGE
    panel.style.maxBlockSize = `${most}px`
    const box = panel.getBoundingClientRect()
    if (box.height >= most) panel.dataset.tall = ''
    else delete panel.dataset.tall
    const gap = Number.isFinite(this.offset) ? this.offset : 4
    const roomAbove = anchor.top - gap - EDGE
    const roomBelow = height - anchor.bottom - gap - EDGE
    const below =
      this.side === 'top'
        ? roomAbove < box.height && roomBelow > roomAbove
        : roomBelow >= box.height || roomBelow > roomAbove
    const wantedTop = below ? anchor.bottom + gap : anchor.top - gap - box.height
    const top = Math.max(EDGE, Math.min(wantedTop, height - EDGE - box.height))
    const rtl = getComputedStyle(this).direction === 'rtl'
    const start = rtl ? anchor.right - box.width : anchor.left
    const end = rtl ? anchor.left : anchor.right - box.width
    const wanted =
      this.align === 'center'
        ? anchor.left + (anchor.width - box.width) / 2
        : this.align === 'end'
          ? end
          : start
    const left = Math.max(EDGE, Math.min(wanted, width - EDGE - box.width))
    panel.dataset.side = below ? 'bottom' : 'top'
    // Pushed over its trigger to stay in the window, it points at nothing.
    if (top !== wantedTop) panel.dataset.clamped = ''
    else delete panel.dataset.clamped
    panel.style.top = `${Math.round(top)}px`
    panel.style.left = `${Math.round(left)}px`
    const centre = anchor.left + anchor.width / 2
    // From the panel's padding edge, where the arrow is placed.
    const arrow = Math.min(Math.max(centre - left - panel.clientLeft, 8), panel.clientWidth - 8)
    panel.style.setProperty('--_arrow-x', `${Math.round(arrow)}px`)
  }

  protected override render(): TemplateResult {
    return html`<slot name="trigger"></slot
      ><div
        class="panel"
        part="panel"
        popover=${this.live ? 'manual' : nothing}
        data-side=${this.side === 'top' ? 'top' : 'bottom'}
        role="group"
        aria-label=${this.label ?? 'More'}
        ?hidden=${!this.open}
      >
        <slot></slot>${this.arrow ? html`<span class="arrow" part="arrow"></span>` : nothing}
      </div>`
  }
}

define('st-popover', StPopover)

/**
 * The box an element lays out as: its own, or for one with no box of its own
 * (`display: contents`, such as a native st-button or a slot holder) its first
 * child's that has one. None: it is hidden.
 */
function boxOf(element: Element): DOMRect | undefined {
  return boxedOf(element)?.getBoundingClientRect()
}

/** The element `boxOf` measures: the element itself, or its first child with a box. */
function boxedOf(element: Element): Element | undefined {
  const box = element.getBoundingClientRect()
  if (box.width > 0 || box.height > 0) return element
  for (const child of element.children) {
    const inner = boxedOf(child)
    if (inner !== undefined) return inner
  }
  return undefined
}

/** The first open <dialog> on an event's path, if any. */
function openDialogIn(path: readonly EventTarget[]): HTMLDialogElement | null {
  const found = path.find(node => node instanceof HTMLDialogElement && node.open)
  return found instanceof HTMLDialogElement ? found : null
}

/** The open <dialog> an element stands in, through the slots it is shown in and out of shadow roots. */
function openDialogAround(element: Element): HTMLDialogElement | null {
  let at: Node | null = element
  while (at !== null) {
    if (at instanceof HTMLDialogElement && at.open) return at
    const slot: HTMLSlotElement | null = at instanceof Element ? at.assignedSlot : null
    at = slot ?? (at instanceof ShadowRoot ? at.host : at.parentNode)
  }
  return null
}
