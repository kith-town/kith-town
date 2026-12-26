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
// children with `role="menuitem"` (or `menuitemradio`, and `role="separator"` between groups), each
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
import { MenuRows } from './internal/menu-rows'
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

  /** The menu-button pattern, in `native`. */
  readonly #menu = new MenuRows(this, {
    panel: () => this.#panel,
    isOpen: () => this.open,
    set: open => this.#set(open),
    drawn: () => this.updateComplete
  })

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
    this.addEventListener('click', event => this.native && this.#menu.clicked(event))
    this.addEventListener('click', event => this.native && this.#menu.picked(event), {
      capture: true
    })
    this.addEventListener('keyup', event => this.native && this.#menu.keyup(event))
    // Tabbed on past the last row: a menu left open covers what the keyboard is on. No
    // relatedTarget is the window losing focus, or a press on nothing, which `#outside` hears.
    this.addEventListener('focusout', event => {
      if (this.native || !this.open || !(event.relatedTarget instanceof Node)) return
      if (event.relatedTarget !== this && !this.contains(event.relatedTarget)) this.open = false
    })
    this.addEventListener('keydown', event => {
      if (this.native) {
        this.#menu.keydown(event)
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
    if (this.native) this.#menu.wireTrigger()
    if (!changed.has('open')) return
    if (this.open) document.addEventListener('click', this.#outside)
    else document.removeEventListener('click', this.#outside)
    if (this.native) {
      if (this.open) this.#measure()
      else this.#menu.highlight(undefined)
    }
  }

  get #panel(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>('.panel')
  }

  /** Room below the panel, for a site's max height. */
  #measure(): void {
    const panel = this.#panel
    if (panel === null) return
    const top = panel.getBoundingClientRect().top
    panel.style.setProperty('--st-menu-available-height', `${Math.max(0, innerHeight - top - 8)}px`)
  }

  /** Fires `st-sign-out`; a listener that cancels it signs out itself, and the form stays put. */
  #signOut(event: SubmitEvent): void {
    if (emit(this, 'st-sign-out', {}, true)) return
    event.preventDefault()
    this.open = false
  }

  protected override render(): TemplateResult {
    if (this.native)
      return html`<slot name="trigger" @slotchange=${() => this.#menu.wireTrigger()}></slot>
        <div
          class="panel"
          part="panel"
          role="menu"
          tabindex="-1"
          aria-label=${this.label ?? nothing}
          ?hidden=${!this.open}
          @pointermove=${this.#menu.pointermove}
          @pointerleave=${this.#menu.pointerleave}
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
