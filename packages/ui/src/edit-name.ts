// <st-edit-name>: a name that can be changed where it stands. It reads as the
// text around it, with a pencil after it for whoever may change it (`editable`);
// the pencil opens a field in its place, where Enter saves and Escape leaves it
// as it was.
//
//   <h1><st-edit-name value="The Salt Road" label="Campaign name" editable></st-edit-name></h1>
//
// `st-rename` carries the new name. Left alone, the element shows it at once.
// A page that saves first calls preventDefault(): the field stays open, holding
// what was typed, until the page sets `value` (saved: it closes) or `error`
// (why not, said under the field). Set `busy` meanwhile. Nothing is sent for an
// empty name or an unchanged one. Parts: name, edit, field, error.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, emit } from './internal/element'
import { tokens } from './internal/styles'

/** `st-rename`: the name typed, trimmed. Cancel it to save first. */
export type StRenameEvent = CustomEvent<{ readonly value: string }>

export class StEditName extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: inline;
        overflow-wrap: break-word;
      }
      button {
        display: inline-grid;
        place-items: center;
        inline-size: var(--_tap);
        block-size: var(--_tap);
        /* A finger's room that adds no height to the line it is on. */
        margin-block: calc((1em - var(--_tap)) / 2);
        padding: 0;
        border: 0;
        background: none;
        color: inherit;
        opacity: 0.75;
        vertical-align: middle;
        cursor: pointer;
      }
      button:hover,
      button:focus-visible {
        opacity: 1;
      }
      svg {
        inline-size: 1.125rem;
        block-size: 1.125rem;
        fill: none;
        stroke: currentColor;
        stroke-width: 1.5;
        stroke-linejoin: round;
      }
      input {
        inline-size: 100%;
        min-block-size: var(--_tap);
        padding: 0 var(--_space-2);
        border: var(--_border) solid var(--_line-strong);
        border-radius: var(--_radius);
        background: var(--_raised);
        color: var(--_ink);
        font: inherit;
        letter-spacing: inherit;
      }
      input[readonly] {
        opacity: 0.7;
      }
      .error {
        display: block;
        margin-block-start: var(--_space-1);
        color: var(--_danger-ink);
        font: var(--_text-sm) / 1.4 var(--_font-body);
        letter-spacing: normal;
        text-transform: none;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    value: { type: String },
    label: { type: String },
    editLabel: { type: String, attribute: 'edit-label' },
    placeholder: { type: String },
    maxLength: { type: Number, attribute: 'max-length' },
    editable: { type: Boolean },
    busy: { type: Boolean },
    error: { type: String },
    editing: { state: true },
    hushed: { state: true }
  }

  declare value: string | null | undefined
  /** What the field is, for a screen reader: "Campaign name". */
  declare label: string
  /** The pencil's name. Defaults to "Change the name". */
  declare editLabel: string
  /** Shown for an empty `value`: "Untitled campaign". */
  declare placeholder: string
  declare maxLength: number | undefined
  /** The reader may change it. */
  declare editable: boolean
  /** The page is saving it. */
  declare busy: boolean
  /** Why it was not saved. */
  declare error: string | undefined
  declare editing: boolean
  /** `error` is about an earlier try: it is the page's to clear, so only not shown. */
  declare hushed: boolean

  constructor() {
    super()
    this.value = ''
    this.label = 'Name'
    this.editLabel = 'Change the name'
    this.placeholder = 'Untitled'
    this.editable = false
    this.busy = false
    this.editing = false
    this.hushed = false
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    // A new value is the page's word that it is saved; nobody may edit what they no longer can.
    if (this.editing && (changed.has('value') || !this.editable)) this.editing = false
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (!changed.has('editing') || changed.get('editing') === undefined) return
    if (this.editing) {
      const field = this.#field
      field?.focus()
      field?.select()
      return
    }
    // Back on the pencil, unless the reader has gone on to something else.
    if (document.activeElement === document.body) this.renderRoot.querySelector('button')?.focus()
  }

  get #field(): HTMLInputElement | null {
    return this.renderRoot.querySelector('input')
  }

  #open(): void {
    this.hushed = true
    this.editing = true
  }

  readonly #key = (event: KeyboardEvent): void => {
    // Enter and Escape are the keyboard's own while it composes a character.
    if (event.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      this.#save()
    } else if (event.key === 'Escape' && !this.busy) {
      // Leaves the field alone, not a dialog around it.
      event.preventDefault()
      event.stopPropagation()
      this.editing = false
    }
  }

  #save(): void {
    if (this.busy) return
    const value = this.#field?.value.trim() ?? ''
    this.hushed = false
    if (value === '' || value === (this.value ?? '')) {
      this.editing = false
      return
    }
    if (emit(this, 'st-rename', { value }, true)) this.value = value
  }

  protected override render(): TemplateResult {
    const error = this.hushed || this.busy ? undefined : this.error
    if (this.editing)
      return html`<input
        part="field"
        aria-label=${this.label}
        aria-describedby=${error ? 'error' : nothing}
        aria-invalid=${error ? 'true' : nothing}
        enterkeyhint="done"
        autocomplete="off"
        maxlength=${this.maxLength ?? nothing}
        .defaultValue=${this.value ?? ''}
        ?readonly=${this.busy}
        @keydown=${this.#key}
      />${
        error
          ? html`<span id="error" class="error" part="error" role="alert">${error}</span>`
          : nothing
      }`
    return html`<span part="name">${this.value || this.placeholder}</span>${
      this.editable
        ? html`<button type="button" part="edit" aria-label=${this.editLabel} @click=${() => this.#open()}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 16.5l.8-3.6L13.6 3.6l2.8 2.8-9.3 9.3zM11.6 5.6l2.8 2.8" /></svg></button>`
        : nothing
    }`
  }
}

define('st-edit-name', StEditName)
