// <st-select>: a labelled drop-down choice with a hint and an error line, the
// field's sibling for picking one of a list. The label, select, hint and error
// live in one shadow root, so the label and descriptions are wired to the
// select; it takes part in the form around it like a native select, under its
// `name`. Its choices are the `options` property (or attribute, as JSON): a
// select in a shadow root cannot show <option>s from the page.
//
// With `native`, the site's own <select> goes in the slot and stays in the
// page: its options, form behaviour and handlers are the browser's, and it
// works before script. The host draws nothing and joins no form itself. Its
// look is the site's own rules, or the kit's from `@kithtown/ui/field.css` (at
// zero specificity, so the site's rules win).
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, setFormDisabled } from './internal/element'
import { tokens } from './internal/styles'

/** One choice: what the form submits, what the reader sees, and whether it can be picked. */
export interface SelectOption {
  readonly value: string
  readonly label: string
  readonly disabled?: boolean
}

export class StSelect extends StElement {
  static formAssociated = true
  static override shadowRootOptions: ShadowRootInit = { mode: 'open', delegatesFocus: true }

  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: grid;
        gap: var(--_space-1);
        font-family: var(--_font-body);
      }
      :host([native]) {
        display: contents;
      }
      label {
        font: 600 var(--_text-sm) / 1.3 var(--_font-body);
        color: var(--_ink);
      }
      .required {
        color: var(--_danger-ink);
      }
      select {
        min-block-size: var(--_tap);
        padding: var(--_space-2) var(--_space-3);
        border: var(--_border) solid var(--_line-strong);
        border-radius: var(--_radius);
        /* The arrow, drawn: the browser's own sits tight against the edge. */
        appearance: none;
        padding-inline-end: 2.25rem;
        background:
          linear-gradient(45deg, transparent 50%, currentColor 50%) no-repeat right 17px center / 6px 6px,
          linear-gradient(-45deg, transparent 50%, currentColor 50%) no-repeat right 12px center / 6px 6px,
          var(--_raised);
        color: var(--_ink);
        font: var(--_text-input) / 1.4 var(--_font-body);
        inline-size: 100%;
      }
      @media (forced-colors: active) {
        select {
          appearance: auto;
          padding-inline-end: var(--_space-3);
        }
      }
      .invalid {
        border-color: var(--_danger-ink);
      }
      .hint {
        margin: 0;
        font-size: var(--_text-sm);
        color: var(--_ink-subtle);
      }
      .error {
        margin: 0;
        font-size: var(--_text-sm);
        font-weight: 600;
        color: var(--_danger-ink);
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    label: { type: String },
    name: { type: String, reflect: true },
    value: { type: String },
    options: { type: Array },
    placeholder: { type: String },
    hint: { type: String },
    error: { type: String },
    required: { type: Boolean, reflect: true },
    disabled: { type: Boolean, reflect: true },
    formDisabled: { state: true },
    native: { type: Boolean, reflect: true }
  }

  declare label: string
  declare name: string | undefined
  /** The picked option's value; empty when nothing is picked. */
  declare value: string
  declare options: readonly SelectOption[]
  /** A first, empty choice that reads this, for a select that starts unpicked. */
  declare placeholder: string | undefined
  /** A line under the select that helps pick. */
  declare hint: string | undefined
  /** What is wrong with the choice. Set it to show the error; clear it to hide. */
  declare error: string | undefined
  declare required: boolean
  declare disabled: boolean
  /** Set by a disabled fieldset around it. */
  declare formDisabled: boolean
  /**
   * The site's own <select> in the slot, kept in the page; the element draws
   * nothing and joins no form.
   */
  declare native: boolean

  readonly #internals: ElementInternals | undefined

  constructor() {
    super()
    this.label = ''
    this.value = ''
    this.options = []
    this.required = false
    this.disabled = false
    this.formDisabled = false
    this.native = false
    this.#internals =
      typeof this.attachInternals === 'function' ? this.attachInternals() : undefined
    // Native, a label outside the host labels the host: its press focuses the site's own select.
    this.addEventListener('click', event => {
      if (!this.native || event.composedPath()[0] !== this) return
      const control = this.querySelector('select')
      if (control === null || control.disabled) return
      control.focus()
    })
  }

  #initial: string | undefined

  override connectedCallback(): void {
    super.connectedCallback()
    this.#initial ??= this.value
  }

  protected override updated(changed: PropertyValues<this>): void {
    const internals = this.#internals
    if (internals === undefined) return
    // The site's own select is in the form already: the host adds no value.
    if (this.native) {
      internals.setFormValue(null)
      if (typeof internals.setValidity === 'function') internals.setValidity({})
      return
    }
    const control = this.renderRoot.querySelector<HTMLSelectElement>('#control')
    // The options render after the select, so its value is set here. Once
    // there are options, a value none of them has falls back to what the
    // select shows, as a native select's does; before, it waits for them.
    if (control !== null && control.value !== this.value) {
      if (this.#has(this.value)) control.value = this.value
      else if (this.#list.length > 0) this.value = control.value
    }
    if (
      changed.has('value') ||
      changed.has('options') ||
      changed.has('disabled') ||
      changed.has('formDisabled') ||
      changed.has('native')
    )
      internals.setFormValue(this.#off ? null : this.value)
    // The form checks the host, not the select in its shadow root: mirror the select's validity.
    if (control !== null && typeof internals.setValidity === 'function') {
      if (this.error) internals.setValidity({ customError: true }, this.error, control)
      else if (control.validity.valid) internals.setValidity({})
      else internals.setValidity(control.validity, control.validationMessage, control)
    }
  }

  /** Called by the form when it resets: back to the first value. */
  formResetCallback(): void {
    if (this.native) return
    this.value = this.#initial ?? ''
  }

  /** Called when a fieldset around it is disabled or enabled; the element's own `disabled` is left alone. */
  formDisabledCallback(disabled: boolean): void {
    setFormDisabled(this, disabled)
  }

  /** Disabled by its own attribute or by a disabled fieldset around it. */
  get #off(): boolean {
    return this.disabled || this.formDisabled
  }

  /** The options, or none when a framework or a removed attribute leaves them unset. */
  get #list(): readonly SelectOption[] {
    return this.options ?? []
  }

  #has(value: string): boolean {
    return (
      (this.placeholder !== undefined && value === '') ||
      this.#list.some(option => option.value === value)
    )
  }

  #change(event: Event): void {
    const target = event.target
    if (target instanceof HTMLSelectElement) this.value = target.value
    // A native change event does not cross the shadow boundary; announce it from the host.
    this.dispatchEvent(new Event('change', { bubbles: true }))
  }

  protected override render(): TemplateResult {
    if (this.native) return html`<slot></slot>`
    const described = [this.hint ? 'hint' : '', this.error ? 'error' : ''].filter(Boolean).join(' ')
    return html`<label for="control" part="label"
        >${this.label}${this.required ? html` <span class="required" aria-hidden="true">*</span>` : nothing}</label
      ><select
        id="control"
        part="control"
        class=${this.error ? 'invalid' : ''}
        name=${this.name ?? nothing}
        ?required=${this.required}
        ?disabled=${this.#off}
        aria-describedby=${described === '' ? nothing : described}
        aria-invalid=${this.error ? 'true' : nothing}
        @change=${this.#change}
      >${
        this.placeholder === undefined
          ? nothing
          : html`<option value="" ?selected=${this.value === ''}>${this.placeholder}</option>`
      }${this.#list.map(
        option =>
          html`<option
            value=${option.value}
            ?disabled=${option.disabled === true}
            ?selected=${option.value === this.value}
          >${option.label}</option>`
      )}</select
      >${this.hint ? html`<p id="hint" class="hint" part="hint">${this.hint}</p>` : nothing}${
        this.error ? html`<p id="error" class="error" part="error">${this.error}</p>` : nothing
      }`
  }
}

define('st-select', StSelect)
