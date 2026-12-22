// <st-checkbox>: a check that is on or off, its label its content. In a form it
// submits `value` (default "on") when checked, as a native checkbox does.
// `input` then `change` fire after a press; pressing the label presses the box.
// Its name is its content, or the host's aria-label.
//
// With `native`, the site's own <input type="checkbox"> (alone, or inside the
// site's own <label>) goes in the slot and stays in the page: its semantics,
// form behaviour and handlers are the browser's, tests find it by role, and it
// works before script. Its label sits inside the host, or names the input with
// `for`: a <label> wrapping the host names the host (a form control too), not
// the input. The host draws nothing and joins no form itself. Its look is the
// site's own rules, or the kit's from `@kithtown/ui/choice.css` (at zero
// specificity, so the site's rules win). Parts: control (the label row), box
// (the input).
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, setFormDisabled } from './internal/element'
import { tokens } from './internal/styles'
import { choice } from './internal/choice'

export class StCheckbox extends StElement {
  static formAssociated = true
  static override shadowRootOptions: ShadowRootInit = { mode: 'open', delegatesFocus: true }

  static override styles: CSSResultGroup = [
    tokens,
    choice,
    css`
      input {
        border-radius: calc(var(--_radius) / 2);
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    checked: { type: Boolean, reflect: true },
    disabled: { type: Boolean, reflect: true },
    formDisabled: { state: true },
    name: { type: String, reflect: true },
    value: { type: String },
    required: { type: Boolean, reflect: true },
    native: { type: Boolean, reflect: true },
    hostLabel: { type: String, attribute: 'aria-label' }
  }

  declare checked: boolean
  declare disabled: boolean
  /** Set by a disabled fieldset around it. */
  declare formDisabled: boolean
  declare name: string | undefined
  /** What a form submits when it is checked. Defaults to "on". */
  declare value: string
  /** The form will not submit until it is checked. */
  declare required: boolean
  /**
   * The site's own checkbox in the slot, kept in the page; the element draws
   * nothing and joins no form, and `checked`, `value` and `required` are the
   * site's input's own.
   */
  declare native: boolean
  /** The host's own aria-label, carried onto the box inside: its name when it has no words. */
  declare hostLabel: string | undefined

  readonly #internals: ElementInternals | undefined

  constructor() {
    super()
    this.checked = false
    this.disabled = false
    this.formDisabled = false
    this.value = 'on'
    this.required = false
    this.native = false
    this.#internals =
      typeof this.attachInternals === 'function' ? this.attachInternals() : undefined
    // A page <label for> it, or host.click(), presses the box as it would a native one.
    // Native, a label outside the host labels the host: pass its press to the site's own input.
    this.addEventListener('click', event => {
      if (event.composedPath()[0] !== this) return
      const box = this.native
        ? this.querySelector<HTMLInputElement>('input[type="checkbox"]')
        : this.shadowRoot?.querySelector<HTMLInputElement>('input')
      box?.click()
    })
  }

  #initial: boolean | undefined

  override connectedCallback(): void {
    super.connectedCallback()
    this.#initial ??= this.checked
    // Invalid from the start, before the first render can mirror the box's validity.
    if (
      this.required &&
      !this.checked &&
      !this.native &&
      typeof this.#internals?.setValidity === 'function'
    )
      this.#internals.setValidity({ valueMissing: true }, 'Check this box to go on.')
  }

  protected override updated(changed: PropertyValues<this>): void {
    const internals = this.#internals
    if (internals === undefined) return
    if (this.native) {
      internals.setFormValue(null)
      if (typeof internals.setValidity === 'function') internals.setValidity({})
      return
    }
    if (
      changed.has('checked') ||
      changed.has('value') ||
      changed.has('disabled') ||
      changed.has('formDisabled') ||
      changed.has('native')
    ) {
      internals.setFormValue(this.checked && !this.#off ? this.value : null)
    }
    const box = this.renderRoot.querySelector<HTMLInputElement>('input')
    if (box !== null && typeof internals.setValidity === 'function') {
      if (box.validity.valid) internals.setValidity({})
      else internals.setValidity(box.validity, box.validationMessage, box)
    }
  }

  /** Called by the form when it resets: back to how it started. */
  formResetCallback(): void {
    if (this.native) return
    this.checked = this.#initial ?? false
  }

  /** Called when a fieldset around it is disabled or enabled; the element's own `disabled` is left alone. */
  formDisabledCallback(disabled: boolean): void {
    setFormDisabled(this, disabled)
  }

  /** Disabled by its own attribute or by a disabled fieldset around it. */
  get #off(): boolean {
    return this.disabled || this.formDisabled
  }

  /** The box's state, taken as its `input` fires, so a listener on the host reads it. */
  #input(event: Event): void {
    const box = event.target
    if (box instanceof HTMLInputElement) this.checked = box.checked
  }

  #change(event: Event): void {
    const box = event.target
    if (!(box instanceof HTMLInputElement)) return
    this.checked = box.checked
    // The native input event crosses the shadow boundary; change does not, so announce it from the host.
    this.dispatchEvent(new Event('change', { bubbles: true }))
  }

  /** Has words beside the box; with none, no gap after it. */
  #labelled = true

  protected override firstUpdated(): void {
    // A slot that never gets content fires no slotchange: read it once here.
    const slot = this.renderRoot.querySelector<HTMLSlotElement>('.words slot')
    if (slot !== null) this.#label(slot)
  }

  #slotchange(event: Event): void {
    this.#label(event.target as HTMLSlotElement)
  }

  #label(slot: HTMLSlotElement): void {
    const labelled = slot
      .assignedNodes({ flatten: true })
      .some(
        node =>
          node.nodeType === Node.ELEMENT_NODE ||
          (node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== '')
      )
    if (labelled === this.#labelled) return
    this.#labelled = labelled
    this.requestUpdate()
  }

  protected override render(): TemplateResult {
    if (this.native) return html`<slot></slot>`
    return html`<label part="control"
      ><input
        type="checkbox"
        part="box"
        aria-label=${this.hostLabel ?? nothing}
        .checked=${this.checked}
        ?checked=${this.checked}
        ?disabled=${this.#off}
        ?required=${this.required}
        @input=${this.#input}
        @change=${this.#change}
      /><span class=${this.#labelled ? 'words' : 'words empty'}><slot @slotchange=${this.#slotchange}></slot></span
    ></label>`
  }
}

define('st-checkbox', StCheckbox)
