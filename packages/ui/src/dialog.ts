// <st-dialog>: a modal dialog on the native <dialog>, so focus is trapped,
// Escape closes it and the page behind is inert. Set `open` (or call
// `show()`) to open it; it fires `st-close` with `{ reason }` when it closes.
// Content goes in the default slot, buttons in the `actions` slot.
//
// With `native` it draws nothing: the site's own <dialog> goes in the slot,
// in the site's look, and the element drives it. The site owns `open`: Escape,
// a press outside (not with `alert`) and `close()` fire `st-close`, and the
// site closes it by setting `open` to false, in its handler or later (not by
// closing its <dialog> itself, except within the handler's turn). If the
// browser closes the <dialog> itself (a method="dialog" form, a close
// request), it stays closed and `st-close` says so (`escape` for any browser
// dismissal); the site still sets `open` to false, and to true again to
// reopen it. It opens as a modal (the page
// behind inert and still, the page's <st-toaster> moved in front with it), or
// with `contained` as a dialog over one part of the page that keeps focus in
// itself. Focus starts on `initialFocus` (else its `autofocus`, else the first thing Tab reaches)
// and goes back to `returnFocus` (else what had it before) when it closes.
// The toaster moved into a modal is `position: fixed`: a modal <dialog> that
// takes a transform, filter or containment would box it in, so don't give it
// one. It also inherits the dialog's text styles there, and `body >` selectors
// stop matching it: style the toaster on its own.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, emit, hasSlotted, watchChildren } from './internal/element'
import { deepActive, modalClosed, modalOpened, tabbables, within } from './internal/modal'
import { tokens } from './internal/styles'

/** Why the dialog closed: its close button, Escape, a press outside it, or the page. */
export type DialogCloseReason = 'button' | 'escape' | 'backdrop' | 'action'
export type StCloseEvent = CustomEvent<{ readonly reason: DialogCloseReason }>

export class StDialog extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: contents;
      }
      dialog {
        inline-size: min(100% - 2 * var(--_space-4), var(--_width, 32rem));
        max-block-size: min(100dvh - 2 * var(--_space-4), 48rem);
        padding: 0;
        border: var(--_border) solid var(--_line);
        border-radius: var(--_radius-lg);
        background: var(--_raised);
        color: var(--_ink);
        box-shadow: var(--_shadow);
        font: var(--_text-md) / 1.5 var(--_font-body);
      }
      :host([size='wide']) {
        --_width: 48rem;
      }
      dialog::backdrop {
        background: var(--_overlay);
      }
      header {
        display: flex;
        align-items: center;
        gap: var(--_space-3);
        padding: var(--_space-3) var(--_space-3) var(--_space-3) var(--_space-5);
        border-block-end: var(--_border) solid var(--_line);
      }
      h2 {
        flex: 1;
        margin: 0;
        font: 700 var(--_text-lg) / 1.25 var(--_font-display);
      }
      .close {
        display: inline-grid;
        place-items: center;
        inline-size: var(--_tap);
        block-size: var(--_tap);
        border: 0;
        border-radius: var(--_radius);
        background: none;
        color: var(--_ink-muted);
        font-size: 1.5rem;
        line-height: 1;
        cursor: pointer;
      }
      .close:hover {
        background: var(--_sunken);
        color: var(--_ink);
      }
      .body {
        padding: var(--_space-5);
        overflow: auto;
      }
      footer {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--_space-2);
        padding: 0 var(--_space-5) var(--_space-5);
      }
      footer[hidden] {
        display: none;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    open: { type: Boolean, reflect: true },
    heading: { type: String },
    size: { type: String, reflect: true },
    closeLabel: { type: String, attribute: 'close-label' },
    hasActions: { state: true },
    native: { type: Boolean, reflect: true },
    alert: { type: Boolean, reflect: true },
    contained: { type: Boolean, reflect: true },
    initialFocus: { attribute: false },
    returnFocus: { attribute: false }
  }

  declare open: boolean
  declare heading: string
  /** `default` (32rem) or `wide` (48rem). */
  declare size: 'default' | 'wide'
  /** The close button's accessible name. Defaults to "Close". */
  declare closeLabel: string
  declare hasActions: boolean
  /** Drives the site's own <dialog>, in the slot, instead of drawing one. */
  declare native: boolean
  /** `native`: a question to answer, so a press outside does not close it (Escape still asks). */
  declare alert: boolean
  /** `native`: over one part of the page, not modal; focus stays in it. */
  declare contained: boolean
  /** `native`: where focus starts. Else its `autofocus` element, else the first thing Tab reaches in it. */
  declare initialFocus: HTMLElement | null | undefined
  /** `native`: where focus goes when it closes. Else what had focus before it opened. */
  declare returnFocus: HTMLElement | null | undefined

  constructor() {
    super()
    this.open = false
    this.heading = ''
    this.size = 'default'
    this.closeLabel = 'Close'
    // Shown until the client finds no actions, so server-rendered actions show.
    this.hasActions = true
    this.native = false
    this.alert = false
    this.contained = false
    // `cancel` and `close` do not bubble: catch them on the way down.
    this.addEventListener('cancel', event => this.#nativeCancel(event), true)
    this.addEventListener('close', event => this.#nativeClosed(event), true)
    this.addEventListener('pointerdown', event => {
      if (this.native) this.#pressed = event.target
    })
    this.addEventListener(
      'submit',
      event => {
        const form = event.target
        if (!(form instanceof HTMLFormElement) || !this.#front(event)) return
        const submitter = (event as SubmitEvent).submitter
        // The submitter's formmethod when it is a real one, else the form's.
        const own = submitter?.getAttribute('formmethod')?.toLowerCase()
        const method =
          own === 'get' || own === 'post' || own === 'dialog'
            ? own
            : (form.getAttribute('method') ?? '')
        // Whether the site stopped it is read when the close comes, after
        // every handler (a framework's root listener too) has had it.
        this.#submit = method.toLowerCase() === 'dialog' ? event : undefined
        // A new answer from the person: an earlier question the site kept open is over.
        if (this.#submit !== undefined) this.#pending = false
      },
      true
    )
    this.addEventListener('click', event => {
      if (this.native) this.#nativeBackdrop(event)
    })
  }

  #stop: (() => void) | undefined

  override connectedCallback(): void {
    super.connectedCallback()
    this.#stop = watchChildren(this, () => {
      this.hasActions = hasSlotted(this, 'actions')
    })
    // Moved while open: it opens again where it lands. (The first opening
    // waits for the first update, so properties a framework sets just after
    // inserting it, such as `initialFocus`, are in.)
    if (this.hasUpdated) this.#sync()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#stop?.()
    // Moved while open, it opens again where it lands, going back to the same opener.
    const opener = this.#opener
    this.#hide()
    this.#movedOpener = this.open && opener?.isConnected ? opener : null
    // Taken out for good, not moved: forget it.
    queueMicrotask(() => {
      if (!this.isConnected) this.#movedOpener = null
    })
  }

  /** `contained`: a press outside has asked to close it and is still going on. */
  #pressOutside = false

  /** `native`: the opener kept over a move. */
  #movedOpener: Element | null = null

  get #dialog(): HTMLDialogElement | null {
    return this.renderRoot.querySelector('dialog')
  }

  /** Opens the dialog. */
  show(): void {
    if (this.native && this.#dismissed) {
      // Closed by the browser while `open` stayed true: open it again.
      this.#dismissed = false
      this.#sync()
    }
    this.open = true
  }

  /**
   * Closes the dialog and fires `st-close` with `reason` (default `action`).
   * `native`: only asks, by the event; the site closes it.
   */
  close(reason: DialogCloseReason = 'action'): void {
    if (!this.open) return
    // `native` with nothing on screen (closed by the browser, or no <dialog>): nothing to ask.
    if (this.native && this.#shown === undefined) return
    // One question at a time: a held Escape or a second press waits for the answer.
    if (this.native && this.#closing) return
    this.#ask(reason)
  }

  /** Closes a drawn dialog, or asks the site to close a native one, by `st-close`. */
  #ask(reason: DialogCloseReason): void {
    if (!this.native) this.open = false
    // While the site answers, focus it moves is not pulled back in, and its
    // own <dialog>.close() is the answer, not a new dismissal.
    if (this.native) {
      this.#closing = true
      this.#pending = true
    }
    emit(this, 'st-close', { reason })
    if (!this.native) return
    // A task later the site has answered (a framework's render included): if
    // it kept the dialog open, the question is over.
    setTimeout(() => {
      const dialog = this.#shown
      if (!this.open || dialog === undefined || !dialog.open) return
      // Kept open: the question is over. A later close of its <dialog> is a
      // new one to report (the site answers late by `open`, not by closing it).
      this.#closing = false
      this.#pending = false
      // `contained`, kept open after a press outside: focus that went out comes back.
      if (this.contained && !within(dialog, deepActive())) this.#focusStart(dialog)
    }, 0)
  }

  /**
   * `native`: `st-close` fired and the site has not set `open` since, within
   * the task after it. Its own <dialog>.close() then is its answer.
   */
  #pending = false

  /**
   * `native`: `st-close` has just fired and the site is answering it: in the
   * handler, or within the task after it. A site that answers later closes
   * it by setting `open`.
   */
  #closing = false
  /** `native`: the browser closed it while `open` stayed true; over when the site sets `open` to false. */
  #dismissed = false
  /** `native`: the last method="dialog" submit in it: unless stopped, the close that follows is an answer. */
  #submit: Event | undefined
  /** `native`: the tabindex it gave the site's <dialog> to focus it, taken off again on close. */
  #gaveTabindex = false

  /** `native`: the site's <dialog> it drives. */
  get #own(): HTMLDialogElement | null {
    return this.querySelector(':scope > dialog')
  }

  /** `native`: the <dialog> it has open. */
  #shown: HTMLDialogElement | undefined
  /** `native`: what had focus before it opened. */
  #opener: Element | null = null
  /** `native`: stops listening to the document. */
  #unlisten: (() => void) | undefined

  #sync(): void {
    if (!this.native) {
      this.#hide()
      return
    }
    const own = this.#own
    // The site took its <dialog> away (or swapped it) while open: let go of the old one.
    if (this.#shown !== undefined && this.#shown !== own) this.#hide()
    // Closed by the browser: it waits for the site's `open` to go false.
    if (this.open && this.isConnected && own !== null && !this.#dismissed) this.#reveal(own)
    else this.#hide()
  }

  #reveal(dialog: HTMLDialogElement): void {
    if (this.#shown === dialog) return
    // The light-DOM element with focus (a kit button's host, not its inner
    // <button>), as presses outside are seen from the document. Moved while
    // open: the one from before the move. Focus already inside (the site
    // opened it first): no opener to go back to.
    const active = this.#movedOpener ?? document.activeElement
    this.#movedOpener = null
    this.#opener = active !== null && within(dialog, active) ? null : active
    this.#submit = undefined
    this.#closing = false
    this.#pending = false
    // Shown already (markup that ships `open`, or opened by the site): a
    // modal the site opened itself is taken as it is; anything else opens
    // again our way, without the `close` event `close()` would fire.
    const modal = dialog.open && isModal(dialog)
    if (this.contained || !modal) {
      // A modal is closed properly (taking it out of the top layer; the
      // `close` event that follows finds it open again and is ignored); a
      // plain open one just loses its attribute, with no `close` event.
      if (modal) dialog.close()
      else if (dialog.open) dialog.removeAttribute('open')
      if (this.contained) dialog.show()
      else if (typeof dialog.showModal === 'function') dialog.showModal()
      else dialog.setAttribute('open', '')
    }
    this.#shown = dialog
    // A contained one takes focus when its plain content is pressed, so Escape
    // still reaches it (focus would otherwise fall to <body>).
    if (this.contained && !dialog.hasAttribute('tabindex')) {
      dialog.tabIndex = -1
      this.#gaveTabindex = true
    }
    // Focus first: the toaster a modal takes in must not be where focus starts.
    this.#focusStart(dialog)
    if (!this.contained) modalOpened(dialog)
    const keydown = (event: KeyboardEvent): void => this.#nativeKey(event)
    const pointerdown = (event: PointerEvent): void => this.#outside(event)
    const focusin = (event: FocusEvent): void => this.#strayFocus(event)
    const focusout = (event: FocusEvent): void => this.#droppedFocus(event)
    // On the window, in the bubbling phase: a press the page's own handlers
    // already took (an inline edit's Escape, a hover popover in it, anything
    // listening on the document) has been marked by then.
    window.addEventListener('keydown', keydown)
    if (this.contained) {
      document.addEventListener('pointerdown', pointerdown, true)
      document.addEventListener('focusin', focusin)
      document.addEventListener('focusout', focusout)
    }
    this.#unlisten = () => {
      window.removeEventListener('keydown', keydown)
      document.removeEventListener('pointerdown', pointerdown, true)
      document.removeEventListener('focusin', focusin)
      document.removeEventListener('focusout', focusout)
    }
  }

  #focusStart(dialog: HTMLDialogElement): void {
    const wanted = this.initialFocus
    const autofocus = dialog.querySelector<HTMLElement>('[autofocus]')
    // The site's choice, then its own `autofocus`, then the Tab stops in order:
    // the first that takes focus.
    const candidates = [
      ...(wanted?.isConnected && within(dialog, wanted) ? [wanted] : []),
      ...(autofocus === null ? [] : [autofocus]),
      ...tabbables(dialog)
    ]
    for (const candidate of candidates) {
      candidate.focus()
      if (within(dialog, deepActive())) return
    }
    if (!dialog.hasAttribute('tabindex')) {
      dialog.tabIndex = -1
      this.#gaveTabindex = true
    }
    dialog.focus()
  }

  // Any write of `open = false` ends a browser dismissal, even one undone
  // before the next update (false then true again in one task).
  override requestUpdate(...args: Parameters<StElement['requestUpdate']>): void {
    if (args[0] === 'open' && this.open === false) this.#dismissed = false
    super.requestUpdate(...args)
  }

  /** Lets go of the shown dialog, and gives focus back. */
  #hide(): void {
    const dialog = this.#shown
    if (dialog === undefined) return
    this.#shown = undefined
    this.#closing = false
    this.#unlisten?.()
    this.#unlisten = undefined
    const active = deepActive()
    // Give focus back only if it was still in the dialog (a toast it holds
    // included), lost with it, or already back on the opener (where the
    // browser's own close puts it), never taking it from where the person
    // has since put it. Read before the toaster moves out.
    const lost =
      active === null ||
      active === document.body ||
      within(dialog, active) ||
      (this.#opener !== null && document.activeElement === this.#opener)
    if (dialog.open) dialog.close()
    if (this.#gaveTabindex) dialog.removeAttribute('tabindex')
    this.#gaveTabindex = false
    modalClosed(dialog)
    const target = this.returnFocus?.isConnected ? this.returnFocus : this.#opener
    this.#opener = null
    if (!(target instanceof HTMLElement)) return
    if (this.#pressOutside) {
      // Closed by a press outside that is still going on: the press moves
      // focus when it lands. Once it has, give focus back only if it fell to
      // nothing (blank page), never from a field the person pressed into.
      this.#pressOutside = false
      const after = (): void => {
        setTimeout(() => {
          const now = document.activeElement
          if ((now === null || now === document.body) && target.isConnected) target.focus()
        }, 0)
      }
      const done = (): void => {
        document.removeEventListener('pointerup', done)
        document.removeEventListener('pointercancel', done)
        after()
      }
      document.addEventListener('pointerup', done)
      document.addEventListener('pointercancel', done)
      return
    }
    if (lost && target.isConnected) target.focus()
  }

  /**
   * `native`: did `event` happen in this dialog, and not in an open one inside
   * it (a site's or a kit element's, in a shadow root)?
   */
  #front(event: Event): boolean {
    const dialog = this.#shown
    if (dialog === undefined) return false
    const inner = event.composedPath().find(node => node instanceof HTMLDialogElement && node.open)
    return inner === dialog
  }

  #nativeKey(event: KeyboardEvent): void {
    if (!this.#front(event) || event.defaultPrevented) return
    if (event.key === 'Escape' && !event.isComposing) {
      // A popover open in it (a menu, a picker) is the browser's to close first.
      if (hasOpenPopover(this.#shown)) return
      // A toast the modal holds is not the dialog: Escape there leaves it open
      // (taken, so the browser does not turn it into a close request either).
      if (onToaster(event)) {
        event.preventDefault()
        return
      }
      event.preventDefault()
      this.close('escape')
    } else if (event.key === 'Tab' && this.contained) {
      this.#wrapTab(event)
    }
  }

  /** `contained`: Tab past either end comes round to the other. */
  #wrapTab(event: KeyboardEvent): void {
    const dialog = this.#shown
    if (dialog === undefined) return
    const stops = tabbables(dialog)
    const first = stops[0]
    const last = stops.at(-1)
    const active = deepActive()
    if (first === undefined || last === undefined) {
      event.preventDefault()
      return
    }
    if (event.shiftKey && (active === first || active === dialog)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  /** `contained`: focus that lands outside it is brought back. */
  #strayFocus(event: FocusEvent): void {
    const dialog = this.#shown
    if (this.#closing || dialog === undefined || !(event.target instanceof Node)) return
    if (within(dialog, event.target) || onToaster(event) || inOtherDialog(event, dialog)) return
    this.#focusStart(dialog)
  }

  /**
   * `contained`: focus that left it for nowhere (a press on the page's blank
   * space, which fires no `focusin`) comes back to where it was, so Escape
   * and Tab still reach it.
   */
  #droppedFocus(event: FocusEvent): void {
    const dialog = this.#shown
    const from = event.target
    if (dialog === undefined || event.relatedTarget !== null || !(from instanceof Node)) return
    if (!within(dialog, from)) return
    setTimeout(() => {
      if (this.#shown !== dialog || this.#closing) return
      const now = document.activeElement
      if (now !== null && now !== document.body) return
      if (from instanceof HTMLElement && from.isConnected && within(dialog, from)) from.focus()
      else this.#focusStart(dialog)
    }, 0)
  }

  /** `contained`: a press outside it closes it, unless it is an `alert`. */
  #outside(event: PointerEvent): void {
    const dialog = this.#shown
    // One question at a time: a second press while the site answers asks nothing more.
    if (dialog === undefined || this.alert || this.#closing || !(event.target instanceof Node))
      return
    if (within(dialog, event.target) || onToaster(event) || this.#inOtherModal(event)) return
    // A press on what opened it is that control's to answer (a toggle closes it itself).
    // Both what opened it and where focus goes back count as its controls.
    const path = event.composedPath()
    for (const control of [this.#opener, this.returnFocus]) {
      // Only a control (a toggle), never a region that happened to hold focus.
      if (control === null || control === undefined || !control.matches(CONTROL)) continue
      if (path.includes(control)) return
    }
    this.#pressOutside = true
    this.close('backdrop')
    // Kept open: the press is just a press.
    setTimeout(() => {
      this.#pressOutside = false
    }, 0)
  }

  /** `contained`: the event is in a modal opened over the page (a confirm it asked): not a press outside. */
  #inOtherModal(event: Event): boolean {
    return event
      .composedPath()
      .some(
        node =>
          node instanceof HTMLDialogElement && node !== this.#shown && node.open && isModal(node)
      )
  }

  #nativeCancel(event: Event): void {
    if (!this.native || event.target !== this.#shown) return
    // One the browser will not let be stopped (a back gesture, a repeated
    // request): the close that follows reports it.
    if (!event.cancelable) return
    // Escape (or the platform's back gesture): asked, not done.
    event.preventDefault()
    this.close('escape')
  }

  #nativeClosed(event: Event): void {
    const dialog = this.#shown
    if (!this.native || event.target !== dialog || dialog.open) return
    // It closed without the element: the site closed it while answering an
    // `st-close` (nothing more to say), or the browser did, for a form with
    // method="dialog" (an answer) or a close request (a dismissal). Follow
    // it, as the drawn dialog does, so `open` says what is on screen.
    const answering = this.#pending
    const submitted = this.#submit !== undefined && !this.#submit.defaultPrevented
    this.#submit = undefined
    this.#hide()
    this.#dismissed = true
    // The site owns `open`: it answers by setting it to false (when it likes;
    // until then the dialog stays closed), and to true again to reopen it.
    if (!answering) this.#ask(submitted ? 'action' : 'escape')
    this.#closing = false
  }

  #nativeBackdrop(event: MouseEvent): void {
    const dialog = this.#shown
    const started = this.#pressed
    this.#pressed = null
    if (dialog === undefined || this.alert || this.contained) return
    if (event.target !== dialog || started !== dialog || event.detail > 1) return
    if (outsideBox(dialog, event)) this.close('backdrop')
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('native') && !this.native) this.#hide()
    if ((changed.has('open') && !this.open) || changed.has('native')) this.#dismissed = false
    if (changed.has('open')) this.#pending = false
    if (changed.has('contained') && this.#shown !== undefined) {
      // Another kind of dialog now: open it again as that.
      this.#hide()
      this.#sync()
    }
    if (this.native) {
      if (changed.has('open') || changed.has('native')) this.#sync()
      return
    }
    if (!changed.has('open') && !changed.has('native')) return
    const dialog = this.#dialog
    if (dialog === null) return
    if (this.open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal()
      else dialog.setAttribute('open', '')
    } else if (!this.open && dialog.open) {
      dialog.close()
    }
  }

  #cancel(event: Event): void {
    event.preventDefault()
    this.close('escape')
  }

  #closed(): void {
    // The browser closed the dialog itself, without a cancel event (Chrome does
    // on a second Escape): keep the element's state and listeners in step.
    // A close queued before the dialog was opened again is stale: ignore it.
    const dialog = this.#dialog
    if (this.open && dialog !== null && !dialog.open) this.close('escape')
  }

  /** Where the last press started: a drag that ends on the backdrop, or a double press, isn't a click on it. */
  #pressed: EventTarget | null = null

  #backdrop(event: MouseEvent): void {
    const dialog = event.currentTarget as HTMLDialogElement
    const started = this.#pressed
    this.#pressed = null
    if (event.target !== dialog || started !== dialog || event.detail > 1) return
    if (outsideBox(dialog, event)) this.close('backdrop')
  }

  protected override render(): TemplateResult {
    if (this.native) return html`<slot @slotchange=${() => this.#sync()}></slot>`
    return html`<dialog
      part="dialog"
      aria-labelledby=${this.heading ? 'heading' : nothing}
      @cancel=${this.#cancel}
      @close=${this.#closed}
      @pointerdown=${(event: PointerEvent) => {
        this.#pressed = event.target
      }}
      @click=${this.#backdrop}
    >
      <header part="header">
        <h2 id="heading" part="heading">${this.heading}</h2>
        <button class="close" type="button" aria-label=${this.closeLabel} @click=${() => this.close('button')}>
          <span aria-hidden="true">×</span>
        </button>
      </header>
      <div class="body" part="body"><slot></slot></div>
      <footer part="actions" ?hidden=${!this.hasActions}>
        <slot name="actions"></slot>
      </footer>
    </dialog>`
  }
}

define('st-dialog', StDialog)

/** What counts as a control that opened a dialog, whose own presses are its to answer. */
const CONTROL =
  'button, a[href], input, select, summary, [role="button"], [aria-expanded], [aria-haspopup], st-button'

/** Whether a popover (or picker) is open inside `dialog`. */
function hasOpenPopover(dialog: HTMLDialogElement | undefined): boolean {
  if (dialog === undefined) return false
  // Only popovers the browser closes on Escape (auto, hint); a manual one is the site's.
  return deepMatch(dialog, ':popover-open:is([popover=""], [popover="auto" i], [popover="hint" i])')
}

/** Whether anything in `root`, its open shadow roots included, matches `selector`. */
function deepMatch(root: Element | ShadowRoot, selector: string): boolean {
  try {
    if (root.querySelector(selector) !== null) return true
  } catch {
    return false
  }
  for (const element of root.querySelectorAll('*')) {
    if (element.shadowRoot !== null && deepMatch(element.shadowRoot, selector)) return true
  }
  return false
}

/** Whether `event` happened in an open <dialog> other than `own` (another contained one, a modal). */
function inOtherDialog(event: Event, own: HTMLDialogElement): boolean {
  return event
    .composedPath()
    .some(node => node instanceof HTMLDialogElement && node !== own && node.open)
}

/** Whether `dialog` is open as a modal (`:modal`; false where the browser cannot say). */
function isModal(dialog: HTMLDialogElement): boolean {
  try {
    return dialog.matches(':modal')
  } catch {
    return false
  }
}

/** Whether `event` happened on the page's toaster, which an open dialog leaves alone. */
function onToaster(event: Event): boolean {
  return event
    .composedPath()
    .some(node => node instanceof Element && node.localName === 'st-toaster')
}

/**
 * The <dialog> is the target both for its backdrop and for its own padding or
 * scrollbar: a press is outside only when it lands beyond its box.
 */
function outsideBox(dialog: HTMLDialogElement, event: MouseEvent): boolean {
  const box = dialog.getBoundingClientRect()
  const inside =
    event.clientX >= box.left &&
    event.clientX <= box.right &&
    event.clientY >= box.top &&
    event.clientY <= box.bottom
  return !inside || box.width === 0
}
