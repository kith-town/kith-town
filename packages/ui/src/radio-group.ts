// <st-radio-group>: holds the choice among its <st-radio>s. It is the
// radiogroup, joins the form around it under its `name` with the chosen
// radio's `value`, moves the choice with the arrow keys (one tab stop for the
// whole group) and fires `input` then `change` when a press or a key changes it. Server
// rendered, it cannot reach its radios: mark the chosen one `checked` so the
// first paint shows it. Part: group.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define, setFormDisabled } from './internal/element'
import { tokens } from './internal/styles'
import type { StRadio } from './radio'
import './radio'

// An upgraded radio's properties are current; one not yet upgraded has only its attributes.
const radioValue = (radio: StRadio): string =>
  radio.matches(':defined') ? radio.value : (radio.getAttribute('value') ?? 'on')
const isChecked = (radio: StRadio): boolean =>
  radio.matches(':defined') ? radio.checked : radio.hasAttribute('checked')
const isDisabled = (radio: StRadio): boolean =>
  radio.matches(':defined') ? radio.disabled : radio.hasAttribute('disabled')

type Step = 1 | -1 | 'first' | 'last'

/** The arrow keys that move the choice, and which way. */
const STEP: Readonly<Record<string, Step>> = {
  ArrowDown: 1,
  ArrowRight: 1,
  ArrowUp: -1,
  ArrowLeft: -1,
  Home: 'first',
  End: 'last'
}

export class StRadioGroup extends StElement {
  static formAssociated = true

  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: block;
      }
      [part='group'] {
        display: flex;
        flex-direction: column;
        gap: var(--_space-1);
      }
      :host([inline]) [part='group'] {
        flex-direction: row;
        flex-wrap: wrap;
        gap: var(--_space-4);
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    name: { type: String, reflect: true },
    value: { type: String },
    label: { type: String },
    required: { type: Boolean, reflect: true },
    disabled: { type: Boolean, reflect: true },
    formDisabled: { state: true },
    inline: { type: Boolean, reflect: true },
    hostLabel: { type: String, attribute: 'aria-label' }
  }

  declare name: string | undefined
  /** The chosen radio's value; empty when none is chosen. */
  declare value: string
  /**
   * The group's name for screen readers, read before its options; it is not
   * drawn (a page shows its own heading or legend). Without it, the host's
   * aria-label names it.
   */
  declare label: string | undefined
  /** The form will not submit until one is chosen. */
  declare required: boolean
  declare disabled: boolean
  /** Set by a disabled fieldset around it. */
  declare formDisabled: boolean
  /** The options on one line, wrapping, instead of a column. */
  declare inline: boolean
  /** The host's own aria-label, carried onto the radiogroup inside. */
  declare hostLabel: string | undefined

  readonly #internals: ElementInternals | undefined

  constructor() {
    super()
    this.value = ''
    this.required = false
    this.disabled = false
    this.formDisabled = false
    this.inline = false
    this.#internals =
      typeof this.attachInternals === 'function' ? this.attachInternals() : undefined
    this.addEventListener('keydown', event => this.#key(event))
  }

  #initial: string | undefined
  /** Pressed or reset since it started: a late checked radio no longer sets the starting choice. */
  #touched = false
  /** The chosen radio itself, so radios that share a value are told apart. */
  #chosen: StRadio | undefined
  /** The radio it started on, for a reset. */
  #initialChosen: StRadio | undefined
  /** The chosen radio's value when the group last synced: tells a renamed radio from a new group value. */
  #chosenValue: string | undefined
  /** Re-syncs when a radio is added, removed, disabled or given a new value, at any depth. */
  readonly #watch: MutationObserver | undefined =
    typeof MutationObserver === 'function' ? new MutationObserver(() => this.#sync()) : undefined

  override connectedCallback(): void {
    super.connectedCallback()
    if (typeof customElements !== 'undefined')
      void customElements.whenDefined('st-radio').then(() => this.#sync())
    this.#watch?.observe(this, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['value', 'disabled', 'native']
    })
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#watch?.disconnect()
  }

  /**
   * The group's own radios: not those of a group nested inside it. Read by
   * tag, so radios that have not upgraded yet count.
   */
  #radios(): StRadio[] {
    // A native radio is the browser's to group, not this one's.
    return [...this.querySelectorAll<StRadio>('st-radio:not([native])')].filter(
      radio => radio.closest('st-radio-group') === this
    )
  }

  /** The first time it sees its radios: one written `checked` sets the value. */
  #settle(): void {
    // A server render has no light DOM to read: the radios mark themselves `checked`.
    if (!this.#inDom || this.#initial !== undefined) return
    const radios = this.#radios()
    if (radios.length === 0) return
    if (this.value === '') {
      const marked = radios.find(isChecked)
      if (marked !== undefined) {
        this.value = radioValue(marked)
        // Held by reference too: a radio whose value is '' is still a choice.
        this.#chosen = marked
        this.#initialChosen = marked
      }
    }
    this.#initial = this.value
  }

  /** False in a server render, whose DOM shim cannot query the light DOM. */
  get #inDom(): boolean {
    return typeof this.querySelectorAll === 'function'
  }

  /** `radio` is in this group, drawn by the kit: not removed, moved or made native. */
  #owns(radio: StRadio): boolean {
    return (
      radio.isConnected && !radio.hasAttribute('native') && radio.closest('st-radio-group') === this
    )
  }

  #sync(): void {
    if (!this.#inDom) return
    this.#settle()
    const radios = this.#radios()
    // The chosen radio left (removed, or made native): its value goes with it.
    // Still here under a new value: the group takes the new value.
    if (this.#chosen !== undefined && !this.#owns(this.#chosen)) {
      this.#chosen = undefined
      this.value = ''
    } else if (
      this.#chosen !== undefined &&
      this.value === this.#chosenValue &&
      radioValue(this.#chosen) !== this.#chosenValue
    ) {
      this.value = radioValue(this.#chosen)
    }
    // The radio pressed last, while it keeps the value (radios may share one);
    // else the first with the value. A value with no radio yet stays, so
    // options that arrive later still find it. (A radio that arrives checked
    // says so itself, through take().)
    const chosen =
      this.#chosen !== undefined && radioValue(this.#chosen) === this.value
        ? this.#chosen
        : radios.find(radio => this.value !== '' && radioValue(radio) === this.value)
    this.#chosen = chosen
    this.#chosenValue = chosen === undefined ? undefined : radioValue(chosen)
    const stop =
      chosen !== undefined && !isDisabled(chosen)
        ? chosen
        : radios.find(radio => !isDisabled(radio))
    // The chosen radio is marked even before a query finds it (just connected).
    if (chosen !== undefined && !radios.includes(chosen)) radios.push(chosen)
    for (const radio of radios) {
      // One not upgraded yet is marked when it is (whenDefined, below).
      if (typeof radio.mark === 'function') radio.mark(radio === chosen, radio === stop, this.#off)
    }
    this.#validate(chosen, stop)
  }

  protected override willUpdate(): void {
    // The first choice, read before the first render so it renders once.
    this.#settle()
  }

  /**
   * The form value and validity, anchored on the tab stop so the browser can
   * focus it and say why. Only a chosen, enabled radio's value is submitted,
   * as a native group does: a value no radio shows yet counts as no choice.
   */
  #validate(chosen: StRadio | undefined, stop: StRadio | undefined): void {
    const internals = this.#internals
    if (internals === undefined) return
    const picked = chosen !== undefined && !isDisabled(chosen) && !this.#off
    internals.setFormValue(picked ? this.value : null)
    if (typeof internals.setValidity !== 'function') return
    // As a native group: a checked radio fills `required` even when disabled,
    // and a group with nothing left to choose does not hold the form. With no
    // radios of its own (only native ones), `required` is the inputs' to say.
    if (this.required && chosen === undefined && !this.#off && stop !== undefined)
      internals.setValidity({ valueMissing: true }, 'Choose one of these.', stop)
    else internals.setValidity({})
  }

  protected override updated(): void {
    this.#sync()
  }

  /** The page unchecked the chosen radio: nothing is chosen. Called by the radio. */
  release(radio: StRadio): void {
    if (radio !== this.#chosen) return
    this.#chosen = undefined
    this.value = ''
    this.#sync()
  }

  /** Chooses `radio`, as a press on it does, and fires `change` when the value moved. */
  choose(radio: StRadio): void {
    if (radio.disabled || this.#off || (radio === this.#chosen && radio.value === this.value))
      return
    this.#touched = true
    this.#chosen = radio
    this.value = radio.value
    this.#sync()
    this.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    this.dispatchEvent(new Event('change', { bubbles: true }))
  }

  /**
   * Takes `radio`'s value without a `change`: the page checked that radio, or
   * gave the chosen one a new value. Called by the radio.
   */
  take(radio: StRadio): void {
    // Before the group has read its first choice, that first read covers it.
    if (this.#initial === undefined) return
    if (radio === this.#chosen && radio.value === this.value) return
    this.#chosen = radio
    this.value = radio.value
    // Until someone presses or resets, a radio arriving checked is the starting choice.
    if (!this.#touched) {
      this.#initial = this.value
      this.#initialChosen = radio
    }
    this.#sync()
  }

  #key(event: KeyboardEvent): void {
    const key = STEP[event.key]
    // Left and right swap on a right-to-left page, as a native radio's do.
    const rtl =
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
      getComputedStyle(this).direction === 'rtl'
    const step: Step | undefined = rtl && typeof key === 'number' ? (key === 1 ? -1 : 1) : key
    if (step === undefined || this.#off || event.defaultPrevented) return
    // Alt+Left is the browser's Back; a modified arrow is never a radio move.
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const radios = this.#radios().filter(radio => !isDisabled(radio))
    // Only a key pressed on one of its own radios themselves (it reaches the
    // group from inside that radio's shadow root): not a nested group's, not a
    // text box's, not one in a radio's own words.
    const path = event.composedPath()
    const origin = path[0]
    if (!(origin instanceof Element) || origin.getAttribute('role') !== 'radio') return
    const from = radios.findIndex(radio => radio.shadowRoot?.contains(origin) === true)
    if (from === -1) return
    event.preventDefault()
    const at =
      step === 'first'
        ? 0
        : step === 'last'
          ? radios.length - 1
          : (from + step + radios.length) % radios.length
    const next = radios[at]
    if (next === undefined) return
    this.choose(next)
    next.focus()
  }

  /** Called by the form when it resets: back to the first choice. */
  formResetCallback(): void {
    this.#touched = true
    this.#chosen = this.#initialChosen
    this.value = this.#initial ?? ''
    // The value may not have moved (radios that share one): mark the radios anyway.
    this.#sync()
  }

  /** Called when a fieldset around it is disabled or enabled; the element's own `disabled` is left alone. */
  formDisabledCallback(disabled: boolean): void {
    setFormDisabled(this, disabled)
  }

  get #off(): boolean {
    return this.disabled || this.formDisabled
  }

  #slotchange(): void {
    this.#sync()
  }

  protected override render(): TemplateResult {
    return html`<div
      role="radiogroup"
      part="group"
      aria-label=${this.label || this.hostLabel || nothing}
      aria-required=${this.required ? 'true' : nothing}
      aria-disabled=${this.#off ? 'true' : nothing}
    ><slot @slotchange=${this.#slotchange}></slot></div>`
  }
}

define('st-radio-group', StRadioGroup)
