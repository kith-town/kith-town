// <st-account-menu>: the header's account control. Signed out (no `name`) it
// is a sign-in link to `sign-in-href` (and, with `sign-up-href`, a "Create
// account" link beside it, so every site offers both the same way); signed in it is a button with the
// player's avatar and name that discloses a panel of the site's links (the
// default slot) and a sign-out button. `unavailable` says sign-in is down
// instead of offering a link that fails. Identity is per site: the site
// passes in who is signed in; the element stores nothing.
//
// The sign-in link's words can be the site's own markup in the `sign-in`
// slot. Sign-out POSTs to `sign-out-href` unless a listener cancels the
// `st-sign-out` event it fires first (a site that signs out with fetch and
// stays on the page). Parts: control, avatar, initial, name, panel, sign-out,
// unavailable.
//
// `native` makes it a menu of the site's own making, in the site's look: the
// site writes its trigger (a button) in the `trigger` slot and its rows as
// children with `role="menuitem"` (and `role="separator"` between groups), each
// row doing what its click does. The element runs the menu-button pattern
// around them: the trigger's `aria-haspopup` and `aria-expanded`; a `role=menu`
// panel named by `label`; Enter, Space or the arrows on the trigger open it
// (Down on the first row, Up on the last), a click opens it on the panel; the
// arrows (looping), Home, End and typing a row's first letters move between
// rows, the row under the pointer is the one highlighted; Enter, Space or a
// click choose a row (a row with `aria-disabled="true"` is reached but does
// nothing); choosing, Escape or a click outside close it, and a choice or
// Escape puts focus back on the trigger (Tab closes it and moves on). The highlighted row carries
// `data-highlighted`; open, the host is `[open]`; it fires `st-toggle` with
// `{ open }`. The panel's `--st-menu-available-height` is the room below it in
// the window, for a site's `max-block-size`.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, emit } from './internal/element'
import { control, reach, tokens } from './internal/styles'

export class StAccountMenu extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    control,
    css`
      :host {
        position: relative;
        display: inline-block;
      }
      .control {
        min-block-size: 2.5rem;
        padding-inline: var(--_space-2) var(--_space-3);
        font-size: var(--_text-sm);
      }
      @media (pointer: coarse) {
        .control {
          position: relative;
        }
        .control::after {
          ${reach(css`2.5rem`)}
        }
      }
      .signed-out {
        display: inline-flex;
        gap: var(--_space-2);
        align-items: center;
      }
      .avatar {
        inline-size: 1.75rem;
        block-size: 1.75rem;
        border-radius: 50%;
        object-fit: cover;
        background: var(--_sunken);
      }
      .initial {
        display: inline-grid;
        place-items: center;
        inline-size: 1.75rem;
        block-size: 1.75rem;
        border-radius: 50%;
        background: var(--_brand);
        color: var(--_on-brand);
        font-weight: 700;
      }
      .name {
        max-inline-size: 10rem;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .panel {
        position: absolute;
        inset-inline-end: 0;
        inset-block-start: calc(100% + var(--_space-1));
        z-index: 40;
        display: grid;
        gap: var(--_space-1);
        min-inline-size: 13rem;
        padding: var(--_space-2);
        border: var(--_border) solid var(--_line);
        border-radius: var(--_radius-lg);
        background: var(--_raised);
        box-shadow: var(--_shadow);
      }
      .panel[hidden] {
        display: none;
      }
      :host([native]) .panel {
        display: block;
        outline: none;
      }
      :host([native]) .panel[hidden] {
        display: none;
      }
      ::slotted(a),
      .signout {
        display: flex;
        align-items: center;
        min-block-size: var(--_tap);
        padding: 0 var(--_space-3);
        border: 0;
        border-radius: var(--_radius);
        background: none;
        color: var(--_ink);
        font: var(--_text-sm) / 1.3 var(--_font-body);
        text-align: start;
        text-decoration: none;
        cursor: pointer;
      }
      ::slotted(a:hover),
      .signout:hover {
        background: var(--_sunken);
      }
      form {
        display: contents;
      }
      .signout {
        inline-size: 100%;
      }
      .unavailable {
        font-size: var(--_text-sm);
        color: var(--_ink-subtle);
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    name: { type: String },
    avatar: { type: String },
    signInHref: { type: String, attribute: 'sign-in-href' },
    signInLabel: { type: String, attribute: 'sign-in-label' },
    signUpHref: { type: String, attribute: 'sign-up-href' },
    signUpLabel: { type: String, attribute: 'sign-up-label' },
    signOutHref: { type: String, attribute: 'sign-out-href' },
    signOutLabel: { type: String, attribute: 'sign-out-label' },
    unavailable: { type: Boolean, reflect: true },
    unavailableLabel: { type: String, attribute: 'unavailable-label' },
    open: { type: Boolean, reflect: true },
    native: { type: Boolean, reflect: true },
    label: { type: String }
  }

  /** The signed-in player's display name. Unset: signed out. */
  declare name: string | undefined
  /** The player's avatar URL (their Discord avatar). */
  declare avatar: string | undefined
  /** Where signing in starts. Defaults to `/auth/sign-in`. */
  declare signInHref: string
  /** Defaults to "Sign in". */
  declare signInLabel: string
  /** Where creating an account starts. Unset: no such link. */
  declare signUpHref: string | undefined
  /** Defaults to "Create account". */
  declare signUpLabel: string
  /** Where sign-out POSTs. Defaults to `/auth/sign-out`. */
  declare signOutHref: string
  /** Defaults to "Sign out". */
  declare signOutLabel: string
  /** Sign-in is down: say so rather than link to it. */
  declare unavailable: boolean
  /** Said while sign-in is down. Defaults to "Sign-in unavailable". */
  declare unavailableLabel: string
  declare open: boolean
  /** A menu of the site's own trigger (slot `trigger`) and rows (`role="menuitem"` children). */
  declare native: boolean
  /** The menu's name, in `native` (the trigger's words, or who it is for). */
  declare label: string | undefined

  /** Typed letters, for typeahead, and when they lapse. */
  #typed = ''
  #typedAt = 0

  readonly #outside = (event: Event): void => {
    if (event.composedPath().includes(this)) return
    if (this.native) this.#set(false)
    else this.open = false
  }

  /** Opens or closes it as the person asked, and says so (`st-toggle`, `native` only). */
  #set(open: boolean): void {
    if (this.open === open) return
    this.open = open
    emit(this, 'st-toggle', { open }, false, false)
  }

  constructor() {
    super()
    this.signInHref = '/auth/sign-in'
    this.signInLabel = 'Sign in'
    this.signUpLabel = 'Create account'
    this.signOutHref = '/auth/sign-out'
    this.signOutLabel = 'Sign out'
    this.unavailable = false
    this.unavailableLabel = 'Sign-in unavailable'
    this.open = false
    this.native = false
    this.addEventListener('click', event => {
      if (this.native) this.#nativeClick(event)
    })
    // On the way down to a row: a disabled row's own click never runs, and
    // any other closes the menu once its own click has done its work (even a
    // click that stops there).
    this.addEventListener(
      'click',
      event => {
        if (!this.native) return
        const row = this.#rows.find(each => event.composedPath().includes(each))
        if (row === undefined) return
        if (row.getAttribute('aria-disabled') === 'true') {
          event.preventDefault()
          event.stopPropagation()
          return
        }
        // A row clicked from code while the menu is shut closes nothing.
        if (!this.open) return
        // After the whole dispatch (a microtask would run between a trusted
        // click's listeners, before the row's own).
        setTimeout(() => {
          // Focus goes back to the trigger unless the row's work moved it elsewhere.
          const active = document.activeElement
          const kept = active === null || active === document.body || this.contains(active)
          // Its own work may have closed it already, or opened it again.
          if (this.open) this.#close(kept)
          else if (kept) this.#trigger?.focus()
        }, 0)
      },
      { capture: true }
    )
    // A button clicks on Space's keyup; the keydown already opened the menu.
    this.addEventListener('keyup', event => {
      const trigger = this.#trigger
      if (
        this.native &&
        event.key === ' ' &&
        trigger !== undefined &&
        event.composedPath().includes(trigger)
      )
        event.preventDefault()
    })
    // Tabbed on past the last row: a menu left open covers what the keyboard is on. No
    // relatedTarget is the window losing focus, or a press on nothing, which `#outside` hears.
    this.addEventListener('focusout', event => {
      if (this.native || !this.open || !(event.relatedTarget instanceof Node)) return
      if (event.relatedTarget !== this && !this.contains(event.relatedTarget)) this.open = false
    })
    this.addEventListener('keydown', event => {
      if (this.native) {
        this.#nativeKey(event)
        return
      }
      if (event.key === 'Escape' && this.open) {
        // So a dialog around it stays open.
        event.preventDefault()
        event.stopPropagation()
        this.open = false
        this.renderRoot.querySelector<HTMLElement>('.control')?.focus()
      }
    })
  }

  override connectedCallback(): void {
    super.connectedCallback()
    // Moved while open: listen for outside clicks again.
    if (this.open) document.addEventListener('click', this.#outside)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    document.removeEventListener('click', this.#outside)
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (this.native) this.#wireTrigger()
    if (!changed.has('open')) return
    if (this.open) document.addEventListener('click', this.#outside)
    else document.removeEventListener('click', this.#outside)
    if (this.native) {
      if (this.open) this.#measure()
      else this.#highlight(undefined)
    }
  }

  /** The site's trigger: the first slotted element, or the button inside it. */
  get #trigger(): HTMLElement | undefined {
    const first = this.querySelector<HTMLElement>(':scope > [slot="trigger"]')
    if (first === null) return undefined
    return first.matches('button, [role="button"]')
      ? first
      : (first.querySelector<HTMLElement>('button, [role="button"]') ?? first)
  }

  /** The rows, in order: the site's `role="menuitem"` children. */
  get #rows(): HTMLElement[] {
    return [...this.querySelectorAll<HTMLElement>('[role="menuitem"]')].filter(
      row =>
        row.closest('st-account-menu') === this &&
        row.closest('[slot="trigger"]') === null &&
        row.slot === ''
    )
  }

  get #panel(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>('.panel')
  }

  #wireTrigger(): void {
    const trigger = this.#trigger
    if (trigger === undefined) return
    trigger.setAttribute('aria-haspopup', 'menu')
    trigger.setAttribute('aria-expanded', String(this.open))
  }

  /** Room below the panel, for a site's max height. */
  #measure(): void {
    const panel = this.#panel
    if (panel === null) return
    const top = panel.getBoundingClientRect().top
    panel.style.setProperty('--st-menu-available-height', `${Math.max(0, innerHeight - top - 8)}px`)
  }

  #highlight(row: HTMLElement | undefined): void {
    for (const each of this.#rows) {
      each.toggleAttribute('data-highlighted', each === row)
      // Reached by the arrows only: Tab leaves the menu rather than walking its rows.
      each.tabIndex = -1
    }
    row?.focus()
  }

  get #highlighted(): HTMLElement | undefined {
    return this.#rows.find(row => row.hasAttribute('data-highlighted'))
  }

  /** Opens it, then highlights the first or last row, or focuses the panel. */
  async #openOn(where: 'first' | 'last' | 'panel'): Promise<void> {
    this.#set(true)
    await this.updateComplete
    // Closed again meanwhile: nothing to highlight.
    if (!this.open) return
    const rows = this.#rows
    if (where === 'panel') this.#panel?.focus()
    else this.#highlight(where === 'first' ? rows[0] : rows.at(-1))
  }

  #close(focusTrigger: boolean): void {
    this.#set(false)
    if (focusTrigger) this.#trigger?.focus()
  }

  #choose(row: HTMLElement): void {
    if (row.getAttribute('aria-disabled') === 'true') return
    row.click()
  }

  #nativeKey(event: KeyboardEvent): void {
    const trigger = this.#trigger
    const onTrigger = trigger !== undefined && event.composedPath().includes(trigger)
    if (onTrigger && !this.open) {
      // The held key that just chose a row does not open it again.
      if (event.repeat) return
      const where =
        event.key === 'ArrowUp'
          ? 'last'
          : event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' '
            ? 'first'
            : undefined
      if (where === undefined) return
      event.preventDefault()
      void this.#openOn(where)
      return
    }
    if (!this.open) return
    if (onTrigger && (event.key === 'Enter' || event.key === ' ')) {
      // Its own click is held back (keydown, and Space's keyup): close here.
      event.preventDefault()
      this.#close(false)
      return
    }
    if (event.key === 'Escape') {
      // So a dialog around it stays open.
      event.preventDefault()
      event.stopPropagation()
      this.#close(true)
      return
    }
    if (event.key === 'Tab') {
      // From the trigger, so Tab moves on past the menu, not from a hidden row.
      this.#close(true)
      return
    }
    const rows = this.#rows
    if (rows.length === 0) return
    const current = this.#highlighted
    const at = current === undefined ? -1 : rows.indexOf(current)
    const move: Record<string, HTMLElement | undefined> = {
      ArrowDown: rows[(at + 1) % rows.length],
      ArrowUp: rows[at <= 0 ? rows.length - 1 : at - 1],
      Home: rows[0],
      End: rows.at(-1)
    }
    if (event.key in move) {
      event.preventDefault()
      this.#highlight(move[event.key])
      return
    }
    const row = this.#highlighted
    if ((event.key === 'Enter' || event.key === ' ') && row !== undefined && !onTrigger) {
      event.preventDefault()
      // A held key that opened the menu does not go on to choose its first row.
      if (!event.repeat) this.#choose(row)
      return
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now()
      this.#typed = (now - this.#typedAt > 500 ? '' : this.#typed) + event.key.toLowerCase()
      this.#typedAt = now
      // One letter pressed again and again cycles through the rows it starts.
      const same = [...this.#typed].every(letter => letter === this.#typed[0])
      const word = (same ? (this.#typed[0] ?? '') : this.#typed).trimStart()
      if (word === '') {
        // A space alone: never the page's scroll, never a row.
        event.preventDefault()
        return
      }
      // From the row after the highlighted one (on a new letter), or the top.
      const from = at < 0 ? 0 : at + (word.length === 1 ? 1 : 0)
      const ordered = [...rows.slice(from), ...rows.slice(0, from)]
      const found = ordered.find(each =>
        (each.textContent ?? '').trim().toLowerCase().startsWith(word)
      )
      // Space never scrolls the page behind an open menu.
      if (found !== undefined || event.key === ' ') event.preventDefault()
      if (found !== undefined) this.#highlight(found)
    }
  }

  #nativeClick = (event: MouseEvent): void => {
    const path = event.composedPath()
    const trigger = this.#trigger
    if (trigger !== undefined && path.includes(trigger)) {
      if (this.open) this.#close(true)
      else void this.#openOn('panel')
      return
    }
  }

  #nativePointer = (event: PointerEvent): void => {
    if (!this.open) return
    const row = this.#rows.find(each => event.composedPath().includes(each))
    if (row !== undefined && row !== this.#highlighted) this.#highlight(row)
  }

  #nativeLeave = (): void => {
    if (!this.open || this.#highlighted === undefined) return
    this.#highlight(undefined)
    this.#panel?.focus()
  }

  /** Fires `st-sign-out`; a listener that cancels it signs out itself, and the form stays put. */
  #signOut(event: SubmitEvent): void {
    if (emit(this, 'st-sign-out', {}, true)) return
    event.preventDefault()
    this.open = false
  }

  protected override render(): TemplateResult {
    if (this.native)
      return html`<slot name="trigger" @slotchange=${() => this.#wireTrigger()}></slot>
        <div
          class="panel"
          part="panel"
          role="menu"
          tabindex="-1"
          aria-label=${this.label ?? nothing}
          ?hidden=${!this.open}
          @pointermove=${this.#nativePointer}
          @pointerleave=${this.#nativeLeave}
        >
          <slot></slot>
        </div>`
    if (this.name === undefined || this.name === '') {
      if (this.unavailable) {
        return html`<span class="unavailable" part="unavailable">${this.unavailableLabel}</span>`
      }
      const signIn = html`<a class="control" part="control" href=${this.signInHref}
        ><slot name="sign-in">${this.signInLabel}</slot></a
      >`
      if (!this.signUpHref) return signIn
      return html`<span class="signed-out"
        >${signIn}<a class="control" part="control sign-up" href=${this.signUpHref}
          >${this.signUpLabel}</a
        ></span
      >`
    }
    const face = this.avatar
      ? html`<img class="avatar" part="avatar" src=${this.avatar} alt="" width="28" height="28" />`
      : html`<span class="initial" part="initial" aria-hidden="true">${([...this.name][0] ?? '').toUpperCase()}</span>`
    return html`<button
        class="control"
        part="control"
        type="button"
        aria-expanded=${String(this.open)}
        aria-controls="panel"
        @click=${() => {
          this.open = !this.open
        }}
      >
        ${face}<span class="name" part="name">${this.name}</span>
      </button>
      <div id="panel" class="panel" part="panel" ?hidden=${!this.open}>
        <slot></slot>
        <form method="post" action=${this.signOutHref} @submit=${this.#signOut}>
          <button class="signout" part="sign-out" type="submit">${this.signOutLabel}</button>
        </form>
      </div>`
  }
}

define('st-account-menu', StAccountMenu)
