// <st-toaster>: where short notices appear ("Copied", "Saved", "Could not
// reach the server"), announced to screen readers through a live region.
// `toast()` posts one; it finds the page's <st-toaster> or adds one to the
// body. Notices go away after `duration` ms (0 keeps them until closed), and
// wait while the pointer or the keyboard focus is on them, and while the page is
// hidden (so `onAutoClose` waits for the reader to come back).
//
// A notice can carry a second line (`description`), one action ("Undo") and an
// `id`: posting again under an id replaces that notice where it stands.
// `position` says where the stack stands; `icons` gives each tone (and the
// close button) the site's own SVG. Parts: region, toast, icon, content,
// title, description, cancel, action, close. `label` names the region.
//
// With `native` (set before it connects) it draws its notices in the page, not
// in a shadow root, and brings no styles: the site's stylesheet draws them
// from the same `part` attributes, and the page's own queries see them.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { repeat } from 'lit/directives/repeat.js'
import { unsafeHTML } from 'lit/directives/unsafe-html.js'
import { StElement, define } from './internal/element'
import { heldToaster, placeToaster, restoreToaster } from './internal/modal'
import { type Place, backTo, markPlace } from './focus'
import { tokens } from './internal/styles'

/** A notice's colour: `info` (the default), `success`, `warning` or `danger`. */
export type ToastTone = 'info' | 'success' | 'warning' | 'danger'

/** Where the notices stand. */
export type ToasterPosition = 'bottom-center' | 'bottom-left' | 'bottom-right' | 'top-center'

/** A notice's one action: its label and what pressing it does. The notice goes after. */
export interface ToastAction {
  readonly label: string
  readonly onClick: (event: MouseEvent) => void
}

export interface ToastOptions {
  readonly tone?: ToastTone
  /** Milliseconds before it goes. Defaults to 4000; 0 keeps it until closed. */
  readonly duration?: number
  /** Posting again under the same id replaces the notice where it stands. */
  readonly id?: string | number
  /** A second line under the message. */
  readonly description?: string
  readonly action?: ToastAction
  /** A second, quieter action before `action` ("Keep"). The notice goes after it too. */
  readonly cancel?: ToastAction
  /** Whether it has a close button. Defaults to true. */
  readonly closable?: boolean
  /** Whether it shows its tone's icon (from the toaster's `icons`). Defaults to true. */
  readonly icon?: boolean
  /** Called when it goes by any way: closed, its action, dismissed or timed out. */
  readonly onDismiss?: (toast: ToastRecord) => void
  /** Called when it goes because its time ran out. */
  readonly onAutoClose?: (toast: ToastRecord) => void
}

/** A notice that is showing. */
export interface ToastRecord {
  readonly id: string | number
  readonly message: string
  readonly tone: ToastTone
  readonly description?: string
  readonly action?: ToastAction
  readonly cancel?: ToastAction
}

/** The SVG markup a toaster draws for each tone's icon and for its close button. */
export type ToasterIcons = Partial<Record<ToastTone | 'close', string>>

interface Toast {
  readonly id: string | number
  /** Words, or a node the site built (figures with an arrow glyph between them). */
  readonly message: string | Node
  readonly tone: ToastTone
  readonly options: ToastOptions
  /** Bumped when a post under the same id replaces it, so its old timer is ignored. */
  readonly serial: number
}

interface Timer {
  handle: ReturnType<typeof setTimeout> | undefined
  /** Milliseconds left, while it waits. */
  left: number
  started: number
}

/** The least a held notice has left when the page is shown again, so it can be read. */
const RETURN_MS = 1000

let nextId = 1
let nextSerial = 1

export class StToaster extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        position: fixed;
        inset-block-end: var(--_space-4);
        inset-inline: var(--_space-4);
        z-index: 100;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--_space-2);
        pointer-events: none;
      }
      :host([position='bottom-left']) {
        align-items: flex-start;
      }
      :host([position='bottom-right']) {
        align-items: flex-end;
      }
      :host([position='top-center']) {
        inset-block: var(--_space-4) auto;
      }
      .region {
        display: flex;
        flex-direction: column;
        align-items: inherit;
        gap: var(--_space-2);
      }
      .toast {
        position: relative;
        display: flex;
        align-items: center;
        gap: var(--_space-3);
        max-inline-size: 32rem;
        padding: var(--_space-2) var(--_space-2) var(--_space-2) var(--_space-4);
        border-inline-start: 4px solid var(--_tone);
        border-radius: var(--_radius);
        background: var(--_ink);
        color: var(--_ground);
        box-shadow: var(--_shadow);
        font: 500 var(--_text-sm) / 1.4 var(--_font-body);
        pointer-events: auto;
        animation: rise var(--_motion) ease-out;
        --_tone: var(--_brand);
      }
      :host([position='top-center']) .toast {
        animation-name: drop;
      }
      .toast[data-tone='success'] {
        --_tone: var(--_success);
      }
      .toast[data-tone='warning'] {
        --_tone: var(--_warning);
      }
      .toast[data-tone='danger'] {
        --_tone: var(--_danger-ink);
      }
      .icon {
        display: flex;
        flex-shrink: 0;
        color: var(--_tone);
      }
      .content {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-inline-size: 0;
      }
      .description {
        font-weight: 400;
        opacity: 0.85;
      }
      .action {
        flex-shrink: 0;
        padding: var(--_space-1) var(--_space-2);
        border: 0;
        border-radius: var(--_radius);
        background: var(--_ground);
        color: var(--_ink);
        font: inherit;
        cursor: pointer;
      }
      .cancel {
        flex-shrink: 0;
        padding: var(--_space-1) var(--_space-2);
        border: 0;
        border-radius: var(--_radius);
        background: none;
        color: inherit;
        font: inherit;
        cursor: pointer;
      }
      .close {
        display: inline-grid;
        flex-shrink: 0;
        place-items: center;
        inline-size: 2rem;
        block-size: 2rem;
        padding: 0;
        border: 0;
        border-radius: var(--_radius);
        background: none;
        color: inherit;
        font-size: 1.25rem;
        cursor: pointer;
      }
      @keyframes rise {
        from {
          opacity: 0;
          translate: 0 0.5rem;
        }
      }
      @keyframes drop {
        from {
          opacity: 0;
          translate: 0 -0.5rem;
        }
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    toasts: { state: true },
    closeLabel: { type: String, attribute: 'close-label' },
    position: { type: String, reflect: true },
    icons: { attribute: false },
    native: { type: Boolean, reflect: true },
    label: { type: String }
  }

  declare toasts: readonly Toast[]
  /** The close buttons' accessible name. Defaults to "Dismiss". */
  declare closeLabel: string
  /** Where the notices stand. Defaults to `bottom-center`. */
  declare position: ToasterPosition
  /** The SVG markup for each tone's icon and the close button. None: no icons, and a × to close. */
  declare icons: ToasterIcons
  /** Draws its notices in the page for the site's stylesheet. Read once, when it first connects. */
  declare native: boolean
  /** The region's accessible name. Defaults to "Notifications". */
  declare label: string

  readonly #timers = new Map<string | number, Timer>()
  /** Where the keyboard was when each notice came, by its serial. */
  readonly #raisedBy = new Map<number, Place>()
  /** The pointer is over the notices. */
  #hovered = false
  /** The keyboard focus is in the notices. */
  #focused = false
  /** The document whose visibility holds the clocks, while connected. */
  #watched: Document | undefined
  /** The page was hidden since the clocks last ran on a shown page. */
  #wasHidden = false

  constructor() {
    super()
    this.toasts = []
    this.closeLabel = 'Dismiss'
    this.position = 'bottom-center'
    this.icons = {}
    this.native = false
    this.label = 'Notifications'
    this.addEventListener('pointerenter', () => {
      this.#hovered = true
      this.#hold()
    })
    this.addEventListener('pointerleave', () => {
      this.#hovered = false
      this.#release()
    })
    this.addEventListener('focusin', () => {
      this.#focused = true
      this.#hold()
    })
    this.addEventListener('focusout', event => {
      const to = event.relatedTarget
      if (to instanceof Node && (this.contains(to) || this.renderRoot.contains(to))) return
      this.#focused = false
      this.#release()
    })
  }

  protected override createRenderRoot(): HTMLElement | DocumentFragment {
    return this.native || this.hasAttribute('native') ? this : super.createRenderRoot()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#watched?.removeEventListener('visibilitychange', this.#visibility)
    this.#watched = undefined
    // Moved (into an open dialog, say): its timers start again where it lands.
    this.#hovered = false
    this.#focused = false
    this.#hold()
  }

  override connectedCallback(): void {
    super.connectedCallback()
    // The document it listens on, kept: a node adopted into another
    // has a new owner by the time it leaves.
    this.#watched = this.ownerDocument
    this.#watched.addEventListener('visibilitychange', this.#visibility)
    if (this.#pageHidden) {
      this.#wasHidden = true
      this.#hold()
    } else this.#shown()
  }

  /** Shows `message` (words, or a node the site built); returns a function that takes it away. */
  post(message: string | Node, options: ToastOptions = {}): () => void {
    const id = options.id ?? `toast-${nextId++}`
    const toast: Toast = {
      id,
      message,
      tone: options.tone ?? 'info',
      options,
      serial: nextSerial++
    }
    const at = this.toasts.findIndex(item => item.id === id)
    this.toasts =
      at === -1
        ? [...this.toasts, toast]
        : [...this.toasts.slice(0, at), toast, ...this.toasts.slice(at + 1)]
    markPlace(place => {
      // Gone already: nothing will ask for it.
      if (this.toasts.includes(toast)) this.#raisedBy.set(toast.serial, place)
    })
    this.#stop(id)
    const duration = options.duration ?? 4000
    if (duration > 0) {
      const timer: Timer = { handle: undefined, left: duration, started: 0 }
      this.#timers.set(id, timer)
      if (!this.#held) this.#run(id, timer, toast.serial)
    }
    return () => this.#remove(id, toast.serial, 'dismiss')
  }

  /** Its button was pressed: a keyboard's focus goes back to what raised it. */
  #pressed(toast: Toast, event: MouseEvent): void {
    this.#remove(toast.id, toast.serial, 'dismiss')
    backTo(this.#raisedBy.get(toast.serial) ?? [], event)
    this.#raisedBy.delete(toast.serial)
  }

  /** Takes away the notice with `id`, or every notice. */
  dismiss(id?: string | number): void {
    for (const toast of this.toasts) {
      if (id === undefined || toast.id === id) this.#remove(toast.id, toast.serial, 'dismiss')
    }
  }

  /** The notices showing, oldest first. */
  list(): readonly ToastRecord[] {
    return this.toasts.map(recordOf)
  }

  get #held(): boolean {
    return this.#hovered || this.#focused || !this.isConnected || this.#pageHidden
  }

  /** The page is out of sight (another tab, a minimised window): nobody can read a notice. */
  get #pageHidden(): boolean {
    return this.ownerDocument.visibilityState === 'hidden'
  }

  /** The page was hidden or shown again: the clocks wait while nobody can see them. */
  readonly #visibility = (): void => {
    if (this.#pageHidden) {
      this.#wasHidden = true
      this.#hold()
      return
    }
    this.#shown()
  }

  /**
   * The page is in sight: after a hidden spell, a notice that was about to go
   * stays long enough to be read.
   */
  #shown(): void {
    if (this.#wasHidden) {
      this.#wasHidden = false
      // Every clock stopped, so each gets its floor.
      this.#hold()
      for (const timer of this.#timers.values()) {
        if (timer.handle === undefined) timer.left = Math.max(timer.left, RETURN_MS)
      }
    }
    this.#release()
  }

  #run(id: string | number, timer: Timer, serial: number): void {
    timer.started = Date.now()
    timer.handle = setTimeout(() => this.#remove(id, serial, 'timeout'), timer.left)
  }

  #stop(id: string | number): void {
    const timer = this.#timers.get(id)
    if (timer !== undefined) clearTimeout(timer.handle)
    this.#timers.delete(id)
  }

  /** The pointer or focus came in, or the page was hidden: every notice waits. */
  #hold(): void {
    for (const timer of this.#timers.values()) {
      if (timer.handle === undefined) continue
      clearTimeout(timer.handle)
      timer.handle = undefined
      timer.left = Math.max(0, timer.left - (Date.now() - timer.started))
    }
  }

  /** Neither the pointer, focus nor a hidden page holds them: the clocks run again. */
  #release(): void {
    if (this.#held) return
    for (const [id, timer] of this.#timers) {
      const toast = this.toasts.find(item => item.id === id)
      if (timer.handle === undefined && toast !== undefined) this.#run(id, timer, toast.serial)
    }
  }

  #remove(id: string | number, serial: number, why: 'dismiss' | 'timeout'): void {
    const toast = this.toasts.find(item => item.id === id)
    // Gone, or replaced by a newer post under its id: nothing of this one is left.
    if (toast === undefined || toast.serial !== serial) return
    this.#stop(id)
    if (why === 'timeout') this.#raisedBy.delete(serial)
    this.toasts = this.toasts.filter(item => item !== toast)
    const record = recordOf(toast)
    if (why === 'timeout') toast.options.onAutoClose?.(record)
    toast.options.onDismiss?.(record)
  }

  #description(toast: Toast): TemplateResult | typeof nothing {
    const line = toast.options.description
    return line === undefined
      ? nothing
      : html`<div class="description" part="description">${line}</div>`
  }

  /** The notice's action or its quieter cancel: pressing either runs it, then the notice goes. */
  #button(toast: Toast, which: 'action' | 'cancel'): TemplateResult | typeof nothing {
    const action = toast.options[which]
    if (action === undefined) return nothing
    return html`<button
      class=${which}
      part=${which}
      type="button"
      @click=${(event: MouseEvent) => {
        action.onClick(event)
        if (!event.defaultPrevented) this.#pressed(toast, event)
      }}
    >
      ${action.label}
    </button>`
  }

  #icon(toast: Toast): TemplateResult | typeof nothing {
    const svg = toast.options.icon === false ? undefined : this.icons[toast.tone]
    return svg === undefined
      ? nothing
      : html`<span class="icon" part="icon" aria-hidden="true">${unsafeHTML(svg)}</span>`
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    // A notice taken away with the focus on its button: browsers often send no
    // focusout for a node that leaves, so the clocks would wait for good.
    if (this.#focused && !this.#holdsFocus()) {
      this.#focused = false
      this.#release()
    }
  }

  /**
   * The focus is in a notice. Read in the root the toaster stands in (the
   * page, or a site component's shadow root); its own shadow root's focus
   * shows there as the toaster itself.
   */
  #holdsFocus(): boolean {
    const root = this.getRootNode() as Document | ShadowRoot
    const active = root.activeElement
    return active !== null && this.contains(active)
  }

  protected override render(): TemplateResult {
    const close = this.icons.close
    // A labelled region whose additions are read as they come (not `role="status"`,
    // which re-reads the whole stack on every change).
    return html`<section
      class="region"
      part="region"
      aria-label=${this.label}
      aria-live="polite"
      aria-relevant="additions text"
      aria-atomic="false"
    >
      ${repeat(
        this.toasts,
        toast => toast.id,
        toast =>
          html`<div class="toast" part="toast" data-tone=${toast.tone}>
            ${this.#icon(toast)}
            <div class="content" part="content">
              <div class="title" part="title">${toast.message}</div>
              ${this.#description(toast)}
            </div>
            ${this.#button(toast, 'cancel')}${this.#button(toast, 'action')}
            ${
              toast.options.closable === false
                ? nothing
                : html`<button
                    class="close"
                    part="close"
                    type="button"
                    aria-label=${this.closeLabel}
                    @click=${(event: MouseEvent) => this.#pressed(toast, event)}
                  >
                    ${close === undefined ? html`<span aria-hidden="true">×</span>` : unsafeHTML(close)}
                  </button>`
            }
          </div>`
      )}
    </section>`
  }
}

define('st-toaster', StToaster)

/** What a page reads back about a notice. */
function recordOf(toast: Toast): ToastRecord {
  const { description, action, cancel } = toast.options
  return {
    id: toast.id,
    message: typeof toast.message === 'string' ? toast.message : (toast.message.textContent ?? ''),
    tone: toast.tone,
    ...(description === undefined ? {} : { description }),
    ...(action === undefined ? {} : { action }),
    ...(cancel === undefined ? {} : { cancel })
  }
}

/** The page's toaster: the one an open modal holds, else the first on the page. */
function pageToaster(): StToaster | null {
  return (heldToaster() as StToaster | undefined) ?? document.querySelector<StToaster>('st-toaster')
}

/** Toasters `toast()` just added, and when each is ready to be posted to. */
const settling = new WeakMap<StToaster, Promise<void>>()

/** Posts a notice to the page's <st-toaster>, adding one if there is none. Returns its dismiss function. */
export function toast(message: string | Node, options: ToastOptions = {}): () => void {
  restoreToaster()
  let toaster = pageToaster()
  if (toaster === null) {
    // A live region that arrives holding its message is often not read out,
    // so a new toaster goes in empty and takes posts a moment later.
    toaster = document.createElement('st-toaster') as StToaster
    placeToaster(toaster)
    settling.set(toaster, new Promise(resolve => setTimeout(resolve, 100)))
  }
  const ready = settling.get(toaster)
  if (ready === undefined) return toaster.post(message, options)
  const target = toaster
  let dismiss: (() => void) | undefined
  let cancelled = false
  // Posts wait their turn in call order, so they show in the order they were made.
  void ready.then(() => {
    settling.delete(target)
    if (!cancelled) dismiss = target.post(message, options)
  })
  return () => {
    cancelled = true
    dismiss?.()
  }
}

/** Takes away the page's notice with `id`, or every notice. */
export function dismissToast(id?: string | number): void {
  restoreToaster()
  pageToaster()?.dismiss(id)
}

/** The page's notices showing, oldest first. */
export function activeToasts(): readonly ToastRecord[] {
  return pageToaster()?.list() ?? []
}
