// <st-segmented>: pick one of a few options laid out in a row, such as a view
// (list or cards) or a sort. A radio group: arrow keys move and pick. Fires
// `change`, and takes part in a form under its `name`.
//
// With `multiple` it picks any number of them instead (a filter's chips): a
// group of pressed buttons, each in the tab order, each press turning one on
// or off. `values` holds the picks, and a form gets one entry per pick.
// Style a chosen option through `::part(option checked)` (one) or
// `::part(option pressed)` (multiple).
//
// Given no `options`, it holds the site's own buttons instead, each with its
// own `aria-pressed` and handler: it is then the named group around them in
// the kit's frame, and the buttons, their state and their look stay the
// site's, in the page (server-rendered, styled by the site's own rules, found
// by its tests). The element itself is the group (`role="group"`, named by
// `label`), so a page that never loads its script still has one; write those
// two attributes on it in server-rendered markup. `disabled`, `fill`, `name` and
// `value` then do nothing: the site's buttons carry their own state.
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, setFormDisabled } from './internal/element'
import { ring, tokens } from './internal/styles'

/** One choice: what it submits and what it says. */
export interface SegmentedOption {
  readonly value: string
  readonly label: string
}

export class StSegmented extends StElement {
  static formAssociated = true

  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: inline-flex;
      }
      [part='group'] {
        display: inline-flex;
        padding: 3px;
        gap: 2px;
        border: var(--_border) solid var(--_line-strong);
        border-radius: var(--_radius);
        background: var(--_sunken);
      }
      [role='radio'] {
        min-block-size: calc(var(--_tap) - 8px);
        padding: 0 var(--_space-3);
        border: 0;
        border-radius: calc(var(--_radius) - 2px);
        background: none;
        color: var(--_ink-muted);
        font: 600 var(--_text-sm) / 1.2 var(--_font-body);
        cursor: pointer;
      }
      :host([fill]) {
        display: flex;
      }
      :host([fill]) [part='group'] {
        display: flex;
        inline-size: 100%;
      }
      :host([fill]) [part~='option'] {
        flex: 1 1 0;
      }
      :host([wrap]) [part='group'] {
        flex-wrap: wrap;
      }
      [aria-pressed] {
        min-block-size: calc(var(--_tap) - 8px);
        padding: 0 var(--_space-3);
        border: 0;
        border-radius: calc(var(--_radius) - 2px);
        background: none;
        color: var(--_ink-muted);
        font: 600 var(--_text-sm) / 1.2 var(--_font-body);
        cursor: pointer;
      }
      [aria-pressed='true'],
      [role='radio'][aria-checked='true'] {
        background: var(--st-chosen, var(--_raised));
        color: var(--st-on-chosen, var(--_ink));
        box-shadow: 0 1px 2px rgb(0 0 0 / 0.15);
      }
      /* High contrast drops the ground and the shadow, which are all that mark the pick. */
      @media (forced-colors: active) {
        [aria-pressed='true'],
        [role='radio'][aria-checked='true'] {
          forced-color-adjust: none;
          background: Highlight;
          color: HighlightText;
        }
      }
      [part~='option']:focus-visible {
        ${ring}
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    options: { type: Array },
    value: { type: String, reflect: true },
    multiple: { type: Boolean, reflect: true },
    values: { type: Array },
    fill: { type: Boolean, reflect: true },
    wrap: { type: Boolean, reflect: true },
    label: { type: String },
    name: { type: String, reflect: true },
    disabled: { type: Boolean, reflect: true },
    formDisabled: { state: true }
  }

  /** The choices; as an attribute, JSON. */
  declare options: readonly SegmentedOption[]
  /** The chosen option's value. Defaults to the first option. */
  declare value: string | undefined
  /** Any number of options may be picked, not one: `values` holds them. */
  declare multiple: boolean
  /** With `multiple`, the picked options' values, in the options' order. As an attribute, JSON. */
  declare values: readonly string[]
  /** The options share the row's width. */
  declare fill: boolean
  /** The options wrap onto more lines, for a row of many. */
  declare wrap: boolean
  /** The group's accessible name. */
  declare label: string | undefined
  declare name: string | undefined
  declare disabled: boolean
  /** Set by a disabled fieldset around it. */
  declare formDisabled: boolean

  readonly #internals: ElementInternals | undefined

  constructor() {
    super()
    this.options = []
    this.multiple = false
    this.values = []
    this.fill = false
    this.wrap = false
    this.disabled = false
    this.formDisabled = false
    this.#internals =
      typeof this.attachInternals === 'function' ? this.attachInternals() : undefined
  }

  /** The options; none means it groups the site's own buttons (see the top of this file). */
  get #options(): readonly SegmentedOption[] {
    return this.options ?? []
  }

  get #current(): string | undefined {
    return this.value ?? this.#options[0]?.value
  }

  /** The picks of a `multiple` group, or none while a wrapper has cleared them. */
  get #picked(): readonly string[] {
    return this.values ?? []
  }

  #initial: string | undefined
  #initialValues: readonly string[] = []

  /** What a form reset goes back to: the value (or picks) at the first render, after a wrapper has set them. */
  protected override firstUpdated(): void {
    this.#initial = this.value
    this.#initialValues = this.#picked
  }

  protected override updated(changed: PropertyValues<this>): void {
    // Holding the site's own buttons, the element itself is their named group.
    if (this.#options.length === 0) {
      this.setAttribute('role', 'group')
      this.setAttribute('aria-label', this.label ?? 'Options')
    } else if (changed.has('options') && this.getAttribute('role') === 'group') {
      this.removeAttribute('role')
      this.removeAttribute('aria-label')
    }
    if (
      changed.has('value') ||
      changed.has('values') ||
      changed.has('multiple') ||
      changed.has('name') ||
      changed.has('options') ||
      changed.has('disabled') ||
      changed.has('formDisabled')
    ) {
      this.#internals?.setFormValue(this.#formValue())
    }
  }

  /** What the form submits: the one value, or one entry per pick under `name`. */
  #formValue(): string | FormData | null {
    if (this.#off) return null
    if (!this.multiple) return this.#current ?? null
    // Unnamed, it submits nothing, as an unnamed control does.
    const name = this.name
    if (name === undefined) return null
    const data = new FormData()
    for (const option of this.#options) {
      if (this.#picked.includes(option.value)) data.append(name, option.value)
    }
    return data
  }

  /** Called by the form when it resets: back to the first value (or picks). */
  formResetCallback(): void {
    this.value = this.#initial
    this.values = this.#initialValues
  }

  /** Called when a fieldset around it is disabled or enabled; the element's own `disabled` is left alone. */
  formDisabledCallback(disabled: boolean): void {
    setFormDisabled(this, disabled)
  }

  /** Disabled by its own attribute or by a disabled fieldset around it. */
  get #off(): boolean {
    return this.disabled || this.formDisabled
  }

  /** Picks `value` and fires `change`, as a press does. With `multiple`, turns it on or off. */
  choose(value: string): void {
    if (this.multiple) {
      this.#toggle(value)
      return
    }
    if (
      this.#off ||
      value === this.#current ||
      !this.#options.some(option => option.value === value)
    )
      return
    this.value = value
    this.dispatchEvent(new Event('change', { bubbles: true }))
  }

  #toggle(value: string): void {
    if (this.#off || !this.#options.some(option => option.value === value)) return
    const on = !this.#picked.includes(value)
    const known = this.#options.map(option => option.value)
    // In the options' order; a pick that matches no option (yet) is kept, after them.
    this.values = [
      ...known.filter(v => (v === value ? on : this.#picked.includes(v))),
      ...this.#picked.filter(v => !known.includes(v))
    ]
    this.dispatchEvent(new Event('change', { bubbles: true }))
  }

  #key(event: KeyboardEvent): void {
    // A group of pressed buttons moves with Tab, as buttons do; only a radio group takes the arrows.
    if (this.multiple) return
    const options = this.#options
    const index = options.findIndex(option => option.value === this.#current)
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (step === undefined || this.#off || options.length === 0) return
    event.preventDefault()
    const next = options[(index + step + options.length) % options.length]
    if (next === undefined) return
    this.choose(next.value)
    void this.updateComplete.then(() => {
      this.renderRoot.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
    })
  }

  protected override render(): TemplateResult {
    if (this.#options.length === 0) return html`<div part="group"><slot></slot></div>`
    if (this.multiple)
      return html`<div role="group" part="group" aria-label=${this.label ?? 'Options'}>
        ${this.#options.map(
          option =>
            html`<button
              type="button"
              part=${this.#picked.includes(option.value) ? 'option pressed' : 'option'}
              aria-pressed=${this.#picked.includes(option.value) ? 'true' : 'false'}
              ?disabled=${this.#off}
              @click=${() => this.#toggle(option.value)}
            >${option.label}</button>`
        )}
      </div>`
    const current = this.#current
    // One option is always in the tab order, even when `value` matches none.
    const reachable = this.#options.some(option => option.value === current)
      ? current
      : this.#options[0]?.value
    return html`<div role="radiogroup" part="group" aria-label=${this.label ?? 'Options'} @keydown=${this.#key}>
      ${this.#options.map(
        option =>
          html`<button
            type="button"
            role="radio"
            part=${option.value === current ? 'option checked' : 'option'}
            aria-checked=${option.value === current ? 'true' : 'false'}
            tabindex=${option.value === reachable ? 0 : -1}
            ?disabled=${this.#off}
            @click=${() => this.choose(option.value)}
          >${option.label}</button>`
      )}
    </div>`
  }
}

define('st-segmented', StSegmented)
