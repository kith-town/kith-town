// <st-switch>: an on/off switch for a setting that applies at once. Its label
// is its content. In a form it submits `value` (default "on") when checked.
// Its `change` is cancelable: a page that saves the setting first calls
// preventDefault(), the switch goes back, and the page sets `checked` once the
// save lands, after the event (setting `disabled` while it saves, so a second
// press waits). Parts: control (the button), track, thumb.
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, setFormDisabled } from './internal/element'
import { tokens } from './internal/styles'

export class StSwitch extends StElement {
  static formAssociated = true
  static override shadowRootOptions: ShadowRootInit = { mode: 'open', delegatesFocus: true }

  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: inline-flex;
      }
      button {
        display: inline-flex;
        align-items: center;
        gap: var(--_space-3);
        min-block-size: var(--_tap);
        padding: 0;
        border: 0;
        background: none;
        color: var(--_ink);
        font: var(--_text-md) / 1.3 var(--_font-body);
        cursor: pointer;
        text-align: start;
      }
      button[disabled] {
        cursor: not-allowed;
        opacity: 0.55;
      }
      .track {
        position: relative;
        flex: none;
        inline-size: 2.75rem;
        block-size: 1.5rem;
        border: var(--_border) solid var(--_line-strong);
        border-radius: 999px;
        background: var(--_sunken);
        transition: background var(--_motion);
      }
      .thumb {
        position: absolute;
        inset-block-start: 50%;
        inset-inline-start: 0.2rem;
        inline-size: 1.05rem;
        block-size: 1.05rem;
        border-radius: 50%;
        background: var(--_ink-subtle);
        translate: 0 -50%;
        transition:
          inset-inline-start var(--_motion),
          background var(--_motion);
      }
      [aria-checked='true'] .track {
        background: var(--_brand);
        border-color: var(--_brand);
      }
      [aria-checked='true'] .thumb {
        inset-inline-start: calc(100% - 1.25rem);
        background: var(--_on-brand);
      }
      @media (forced-colors: active) {
        .track,
        .thumb {
          forced-color-adjust: none;
          border-color: ButtonBorder;
          background: ButtonFace;
        }
        .thumb {
          background: ButtonText;
        }
        [aria-checked='true'] .track {
          border-color: Highlight;
          background: Highlight;
        }
        [aria-checked='true'] .thumb {
          background: HighlightText;
        }
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    checked: { type: Boolean, reflect: true },
    disabled: { type: Boolean, reflect: true },
    formDisabled: { state: true },
    name: { type: String, reflect: true },
    value: { type: String }
  }

  declare checked: boolean
  declare disabled: boolean
  /** Set by a disabled fieldset around it. */
  declare formDisabled: boolean
  declare name: string | undefined
  /** What a form submits when it is on. Defaults to "on". */
  declare value: string

  readonly #internals: ElementInternals | undefined

  constructor() {
    super()
    this.checked = false
    this.disabled = false
    this.formDisabled = false
    this.value = 'on'
    this.#internals =
      typeof this.attachInternals === 'function' ? this.attachInternals() : undefined
  }

  #initial: boolean | undefined

  override connectedCallback(): void {
    super.connectedCallback()
    this.#initial ??= this.checked
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (
      changed.has('checked') ||
      changed.has('value') ||
      changed.has('disabled') ||
      changed.has('formDisabled')
    ) {
      this.#internals?.setFormValue(this.checked && !this.#off ? this.value : null)
    }
  }

  /** Called by the form when it resets: back to how it started. */
  formResetCallback(): void {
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

  /** Flips the switch, as a press does, and fires `change`; a cancelled `change` puts it back. */
  toggle(): void {
    if (this.#off) return
    const before = this.checked
    this.checked = !before
    const change = new Event('change', { bubbles: true, cancelable: true })
    if (!this.dispatchEvent(change)) this.checked = before
  }

  protected override render(): TemplateResult {
    return html`<button
      type="button"
      role="switch"
      part="control"
      aria-checked=${this.checked ? 'true' : 'false'}
      ?disabled=${this.#off}
      @click=${() => this.toggle()}
    ><span class="track" part="track"><span class="thumb" part="thumb"></span></span><slot></slot></button>`
  }
}

define('st-switch', StSwitch)
