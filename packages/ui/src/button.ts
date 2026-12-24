// <st-button>: the kit's button. A real <button> (or an <a> when it has an
// `href`) inside, so it is focusable, keyboard-operable and announced as what
// it is. It joins the form around it: `type="submit"` submits it and
// `type="reset"` resets it.
//
// With `native`, the site's own <button> or <a> goes in the slot and stays
// in the page: its semantics, form behaviour and event handlers are the
// browser's, tests find it by role, and it works before script. Its look is
// the site's own rules, or the kit's from `@kithtown/ui/button.css` (by
// `variant` and `size`, at zero specificity, so the site's rules win). A
// native toggle says `aria-pressed` itself.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define, setFormDisabled } from './internal/element'
import { relFor } from './internal/rel'
import { control, reach, tokens } from './internal/styles'

/** `secondary` (the default), `primary` (the page's one main action), `quiet` or `danger`. */
export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger'

export class StButton extends StElement {
  static formAssociated = true
  static override shadowRootOptions: ShadowRootInit = { mode: 'open', delegatesFocus: true }

  static override styles: CSSResultGroup = [
    tokens,
    control,
    css`
      :host {
        display: inline-flex;
        vertical-align: middle;
      }
      .control {
        inline-size: 100%;
      }
      :host([size='sm']) .control {
        min-block-size: 2rem;
        padding: 0 var(--_space-3);
        font-size: var(--_text-sm);
      }
      :host([variant='primary']) .control {
        background: var(--_brand);
        border-color: var(--_brand);
        color: var(--_on-brand);
      }
      :host([variant='primary']) .control:hover {
        filter: brightness(1.08);
      }
      :host([variant='quiet']) .control {
        background: transparent;
        border-color: transparent;
      }
      :host([variant='quiet']) .control:hover {
        background: var(--_sunken);
      }
      :host([variant='danger']) .control {
        background: var(--_danger);
        border-color: var(--_danger-edge);
        color: var(--_on-danger);
      }
      /* After the variants, so a pressed toggle is lit whatever its variant. */
      :host([toggle][pressed]:not([href])) .control {
        background: var(--st-chosen, var(--_brand));
        border-color: var(--st-chosen, var(--_brand));
        color: var(--st-on-chosen, var(--_on-brand));
      }
      /* Native: the site's element is the control, laid out as if it stood
         in the page itself (button.css gives it the kit's look). */
      :host([native]) {
        display: contents;
      }
      /* The spinner takes the words' place, so the button stays the width it was. */
      .control {
        position: relative;
      }
      @media (pointer: coarse) {
        :host([size='sm']) .control::after {
          ${reach(css`2rem`)}
        }
      }
      @media (forced-colors: active) {
        :host([toggle][pressed]:not([href])) .control {
          forced-color-adjust: none;
          background: Highlight;
          border-color: Highlight;
          color: HighlightText;
        }
      }
      :host([busy]:not([native])) .control {
        -webkit-text-fill-color: transparent;
      }
      :host([busy]:not([native])) ::slotted(*) {
        opacity: 0;
      }
      .spinner {
        position: absolute;
        inset: 0;
        margin: auto;
        inline-size: 1em;
        block-size: 1em;
        border: 2px solid currentColor;
        border-inline-end-color: transparent;
        border-radius: 50%;
        animation: spin 700ms linear infinite;
      }
      @keyframes spin {
        to {
          transform: rotate(1turn);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .spinner {
          animation-duration: 2.4s;
        }
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    variant: { type: String, reflect: true },
    size: { type: String, reflect: true },
    type: { type: String },
    href: { type: String, reflect: true },
    target: { type: String },
    rel: { type: String },
    toggle: { type: Boolean, reflect: true },
    pressed: { type: Boolean, reflect: true },
    disabled: { type: Boolean, reflect: true },
    formDisabled: { state: true },
    busy: { type: Boolean, reflect: true },
    label: { type: String },
    expanded: { type: Boolean },
    native: { type: Boolean, reflect: true }
  }

  declare variant: ButtonVariant
  /** `md` (the default, a 44px touch target) or `sm`. */
  declare size: 'md' | 'sm'
  /** `button` (the default), `submit` or `reset`. */
  declare type: 'button' | 'submit' | 'reset'
  /** Makes it a link that looks like a button. */
  declare href: string | undefined
  declare target: string | undefined
  /** The link's `rel`; `noopener` is added when it opens a new tab. */
  declare rel: string | undefined
  /**
   * Makes it a toggle button (not a link): it announces whether it is
   * `pressed`. It is controlled: the page sets `pressed` when it is clicked.
   * Not for a popover's trigger, which announces `expanded` instead.
   */
  declare toggle: boolean
  /** A toggle's state: a pressed toggle wears the brand. */
  declare pressed: boolean
  declare disabled: boolean
  /** Set by a disabled fieldset around it. */
  declare formDisabled: boolean
  /** Shows a spinner in place of the words, at the same width, and blocks presses while work is under way. It keeps the focus. */
  declare busy: boolean
  /** The accessible name, for a button whose content is only an icon. */
  declare label: string | undefined
  /** Whether what this button opens is open; an <st-popover> sets it on its trigger. */
  declare expanded: boolean | undefined

  /**
   * The control is the site's own <button> or <a> in the slot; the kit gives
   * it layout and look only. The other properties but `variant` and `size`
   * are the native element's to say.
   */
  declare native: boolean

  readonly #internals: ElementInternals | undefined

  constructor() {
    super()
    this.variant = 'secondary'
    this.size = 'md'
    this.type = 'button'
    this.disabled = false
    this.formDisabled = false
    this.busy = false
    this.toggle = false
    this.pressed = false
    this.native = false
    this.#internals =
      typeof this.attachInternals === 'function' ? this.attachInternals() : undefined
  }

  /** Called when a fieldset around it is disabled or enabled; the element's own `disabled` is left alone. */
  formDisabledCallback(disabled: boolean): void {
    setFormDisabled(this, disabled)
  }

  /** Disabled by its own attribute or by a disabled fieldset around it. */
  get #off(): boolean {
    return this.disabled || this.formDisabled
  }

  #press(event: MouseEvent): void {
    if (this.#off || this.busy) {
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    const form = this.#internals?.form
    if (form === null || form === undefined) return
    if (this.type === 'submit') form.requestSubmit()
    else if (this.type === 'reset') form.reset()
  }

  protected override render(): TemplateResult {
    if (this.native) return html`<slot></slot>`
    const inner = html`${this.busy ? html`<span class="spinner" aria-hidden="true"></span>` : nothing}<slot></slot>`
    // A busy or disabled link renders as a button, so a press cannot follow it.
    if (this.href !== undefined && !this.#off && !this.busy) {
      return html`<a
        class="control"
        part="control"
        href=${this.href}
        target=${this.target ?? nothing}
        rel=${relFor(this.rel, this.target) ?? nothing}
        aria-label=${this.label ?? nothing}
        >${inner}</a
      >`
    }
    return html`<button
      class="control"
      part="control"
      type="button"
      ?disabled=${this.#off}
      aria-disabled=${this.busy ? 'true' : nothing}
      aria-busy=${this.busy ? 'true' : nothing}
      aria-label=${this.label ?? nothing}
      aria-expanded=${this.expanded === undefined ? nothing : String(this.expanded)}
      aria-pressed=${
        this.toggle && this.href === undefined && this.expanded === undefined
          ? String(this.pressed)
          : nothing
      }
      @click=${this.#press}
    >${inner}</button>`
  }
}

define('st-button', StButton)
