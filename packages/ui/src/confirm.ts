// <st-confirm>: a dialog that asks one yes-or-no question before something
// that cannot be undone. Fires `st-confirm` or `st-cancel`. `confirmDialog()`
// makes one, waits for the answer and removes it:
//
//   if (await confirmDialog({ heading: 'Delete this sheet?', confirmLabel: 'Delete', danger: true })) …
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, emit } from './internal/element'
import { tokens } from './internal/styles'
import type { StButton } from './button'
import type { StDialog } from './dialog'
import './button'
import './dialog'

/** Something to do before answering a question: "Export a copy first". */
export interface ConfirmFirst {
  readonly label: string
  readonly does: () => void
}

export class StConfirm extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: contents;
      }
      p {
        margin: 0;
      }
      .lines {
        display: grid;
        gap: var(--_space-1);
      }
      p + .lines {
        margin-block-start: var(--_space-3);
      }
      .lines p {
        display: grid;
        grid-template-columns: 1.25em 1fr;
      }
      .lines .gone span {
        color: var(--_danger-ink);
      }
      .first {
        margin-block-start: var(--_space-3);
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    open: { type: Boolean, reflect: true },
    heading: { type: String },
    message: { type: String },
    confirmLabel: { type: String, attribute: 'confirm-label' },
    cancelLabel: { type: String, attribute: 'cancel-label' },
    danger: { type: Boolean },
    gone: { type: String },
    kept: { type: String },
    first: { attribute: false }
  }

  declare open: boolean
  declare heading: string
  /** The question's detail, under the heading. Or put content in the slot. */
  declare message: string | undefined
  /** Defaults to "Confirm". Name the action: "Delete", "Leave table". */
  declare confirmLabel: string
  /** Defaults to "Cancel". Say what stays: "Keep the campaign". Never "Cancel" where the action is a cancel. */
  declare cancelLabel: string
  /** Draws the confirm button as destructive. */
  declare danger: boolean
  /** What goes for good, in one line: "Deleted: the sheet and its notes." */
  declare gone: string | undefined
  /** What stays, on the line under it: "Kept: the campaign and its log." */
  declare kept: string | undefined
  /** Something to do before answering, as a quiet button under the message. It leaves the question open. */
  declare first: ConfirmFirst | undefined

  constructor() {
    super()
    this.open = false
    this.heading = ''
    this.confirmLabel = 'Confirm'
    this.cancelLabel = 'Cancel'
    this.danger = false
  }

  /** Told when it leaves the page, answered or not: `confirmDialog` then stops waiting. */
  onRemoved: (() => void) | undefined

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.onRemoved?.()
  }

  // A question about something that can't be undone starts on its safe button, so
  // Enter pressed in haste loses nothing.
  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('open') && this.open && this.danger) void this.#startSafe()
  }

  async #startSafe(): Promise<void> {
    await this.dialog?.updateComplete
    const safe = this.renderRoot.querySelector<StButton>('.safe')
    await safe?.updateComplete
    if (this.open) safe?.focus()
  }

  #answer(yes: boolean, press?: MouseEvent): void {
    // The second press of a double press on what opened it may land on a button: not an answer.
    if (!this.open || (press?.detail ?? 0) > 1) return
    this.open = false
    emit(this, yes ? 'st-confirm' : 'st-cancel', null)
  }

  protected override render(): TemplateResult {
    return html`<st-dialog
      .open=${this.open}
      heading=${this.heading}
      @st-close=${(event: Event) => {
        event.stopPropagation()
        this.#answer(false)
      }}
    >
      ${this.message ? html`<p>${this.message}</p>` : ''}
      ${
        this.gone || this.kept
          ? html`<div class="lines">
              ${this.gone ? html`<p class="gone" part="gone"><span aria-hidden="true">✕</span>${this.gone}</p>` : ''}
              ${this.kept ? html`<p part="kept"><span aria-hidden="true">✓</span>${this.kept}</p>` : ''}
            </div>`
          : ''
      }
      <slot></slot>
      ${
        this.first
          ? html`<st-button class="first" size="sm" @click=${() => this.first?.does()}>${this.first.label}</st-button>`
          : ''
      }
      <st-button class="safe" slot="actions" @click=${(event: MouseEvent) => this.#answer(false, event)}>${this.cancelLabel}</st-button>
      <st-button slot="actions" variant=${this.danger ? 'danger' : 'primary'} @click=${(event: MouseEvent) => this.#answer(true, event)}
        >${this.confirmLabel}</st-button
      >
    </st-dialog>`
  }

  /** The inner dialog, for tests and focus management. */
  get dialog(): StDialog | null {
    return this.renderRoot.querySelector('st-dialog')
  }
}

define('st-confirm', StConfirm)

/** What `confirmDialog` asks. */
export interface ConfirmOptions {
  readonly heading: string
  readonly message?: string
  readonly confirmLabel?: string
  readonly cancelLabel?: string
  readonly danger?: boolean
  readonly gone?: string
  readonly kept?: string
  readonly first?: ConfirmFirst
}

/**
 * Opens an `<st-confirm>` on `document.body` and resolves to the answer: no,
 * when the page takes the dialog away unanswered (a client router's new body).
 */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  const element = document.createElement('st-confirm') as StConfirm
  element.heading = options.heading
  if (options.message !== undefined) element.message = options.message
  if (options.confirmLabel !== undefined) element.confirmLabel = options.confirmLabel
  if (options.cancelLabel !== undefined) element.cancelLabel = options.cancelLabel
  element.danger = options.danger ?? false
  if (options.gone !== undefined) element.gone = options.gone
  if (options.kept !== undefined) element.kept = options.kept
  if (options.first !== undefined) element.first = options.first
  return new Promise(resolve => {
    const done = (answer: boolean): void => {
      resolve(answer)
      element.remove()
    }
    element.onRemoved = () => resolve(false)
    element.addEventListener('st-confirm', () => done(true), { once: true })
    element.addEventListener('st-cancel', () => done(false), { once: true })
    document.body.append(element)
    element.open = true
  })
}
