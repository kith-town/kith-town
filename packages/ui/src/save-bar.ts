// <st-save-bar>: a form's Save, with what became of it in the same row. While
// something is unsaved the row stays at the foot of the screen, so a long form
// never hides it; saved, it stands at the form's own foot again.
//
//   <st-save-bar state="unsaved"><st-button type="submit" variant="primary">Save</st-button></st-save-bar>
//
// For a form with a Save only: one that saves by itself has nothing unsaved.
// An ancestor with `overflow: hidden` stops it sticking (`overflow: clip` does not).
// Parts: bar, status.
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define } from './internal/element'
import { tokens } from './internal/styles'
import { makeRoom } from './stuck'

/** How the form stands; `idle` is untouched, and says nothing. */
export type SaveState = 'idle' | 'unsaved' | 'saving' | 'saved' | 'failed'

const WORDS: Readonly<Record<SaveState, string>> = {
  idle: '',
  unsaved: 'Not saved yet',
  saving: 'Saving…',
  saved: 'Saved',
  failed: 'Couldn’t save. Try again.'
}

export class StSaveBar extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: block;
        color: var(--_ink);
        font: var(--_text-sm) / 1.4 var(--_font-body);
      }
      .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--_space-2) var(--_space-3);
        padding-block: var(--_space-3);
      }
      :host([stuck]) {
        position: sticky;
        inset-block-end: 0;
        z-index: 10;
        border-block-start: var(--_border) solid var(--_line);
        background: var(--st-save-bar-ground, var(--_raised));
      }
      :host([stuck]) .bar {
        padding-block-end: max(var(--_space-3), env(safe-area-inset-bottom));
      }
      .status {
        color: var(--_ink-muted);
      }
      :host([state='failed']) .status {
        color: var(--_danger-ink);
        font-weight: 600;
      }
      @media print {
        :host {
          display: none;
        }
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    state: { type: String, reflect: true },
    message: { type: String },
    stuck: { type: Boolean, reflect: true }
  }

  declare state: SaveState
  /** In place of the state's own words: "The name is taken." */
  declare message: string | undefined
  /** Whether it keeps to the foot of the screen: the element sets it, from `state`. */
  declare stuck: boolean

  #leaveRoom: (() => void) | undefined

  constructor() {
    super()
    this.state = 'idle'
    this.stuck = false
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('state'))
      this.stuck = this.state === 'unsaved' || this.state === 'saving' || this.state === 'failed'
  }

  protected override updated(): void {
    this.#room()
  }

  override connectedCallback(): void {
    super.connectedCallback()
    if (this.hasUpdated) this.#room()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#leaveRoom?.()
    this.#leaveRoom = undefined
  }

  /** A field the keyboard reaches is never left under the bar. */
  #room(): void {
    if (this.stuck && this.isConnected) this.#leaveRoom ??= makeRoom(this, 'bottom')
    else {
      this.#leaveRoom?.()
      this.#leaveRoom = undefined
    }
  }

  protected override render(): TemplateResult {
    return html`<div class="bar" part="bar">
      <slot></slot>
      <span class="status" part="status" role="status">${this.message ?? WORDS[this.state] ?? ''}</span>
    </div>`
  }
}

define('st-save-bar', StSaveBar)
