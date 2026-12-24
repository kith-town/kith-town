// <st-stop-notice>: the pause, on every page of a campaign while its stop sign
// is up. It says nothing of who pressed it. `by` is for the GM's own page only,
// and even there it waits to be asked for: a GM's screen is often one the table
// can see. Fires `st-resume` when whoever may take the sign down does.
//
//   <st-stop-notice game="The Hollow Crown" may-lift></st-stop-notice>
//
// The slot holds what the page adds, such as what became of the reader's own press.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, emit } from './internal/element'
import { stopColours } from './internal/stop'
import { tokens } from './internal/styles'
import './button'

export class StStopNotice extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    stopColours,
    css`
      :host {
        display: block;
        color: var(--_ink);
        font: var(--_text-md) / 1.45 var(--_font-body);
      }
      section {
        display: grid;
        gap: var(--_space-2);
        padding: var(--_space-3) var(--_space-4);
        border: 2px solid var(--_stop);
        border-radius: var(--_radius-lg);
        background: var(--_raised);
      }
      p {
        margin: 0;
      }
      /* Under the header, across the page: the sign's own red, seen at a glance. */
      :host([band]) {
        --st-brand: var(--_stop-ink);
        --st-on-brand: var(--_stop);
        --st-raised: var(--_stop);
        --st-ink: var(--_stop-ink);
        --st-line-strong: var(--_stop-ink);
      }
      :host([band]) section {
        padding-inline: max(var(--_gutter), (100% - var(--_frame)) / 2);
        border: 0;
        border-radius: 0;
        background: var(--_stop);
        color: var(--_stop-ink);
      }
      @media (forced-colors: active) {
        :host([band]) section {
          border-block: 2px solid CanvasText;
        }
      }
      .acts {
        display: flex;
        flex-wrap: wrap;
        gap: var(--_space-2);
      }
      @media print {
        :host {
          display: none;
        }
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    game: { type: String },
    xCard: { type: Boolean, attribute: 'x-card' },
    by: { type: String },
    mayLift: { type: Boolean, attribute: 'may-lift' },
    band: { type: Boolean, reflect: true },
    busy: { type: Boolean },
    error: { type: String },
    shown: { state: true }
  }

  /** The campaign's name, on a page about more than one. */
  declare game: string | undefined
  /** The site calls it the X-Card. */
  declare xCard: boolean
  /** Who pressed it. Set it on the page of the campaign's GM, and nobody else's. */
  declare by: string | undefined
  /** The reader may take it down: the GM, or the one person who pressed it. */
  declare mayLift: boolean
  /** Drawn as a red band across the page, for the place under its header. */
  declare band: boolean
  declare busy: boolean
  /** Why it could not be taken down. */
  declare error: string | undefined
  /** The names the GM asked to see: another who presses since stays unsaid. */
  declare shown: string | undefined

  constructor() {
    super()
    this.xCard = false
    this.mayLift = false
    this.band = false
    this.busy = false
  }

  override willUpdate(changed: PropertyValues): void {
    if (changed.has('by') && this.shown !== this.by) this.shown = undefined
  }

  protected override render(): TemplateResult {
    const shown = Boolean(this.by) && this.shown === this.by
    const name = this.xCard ? 'X-Card' : 'Stop Sign'
    return html`<section part="notice" role="alert" aria-label=${name}>
      <p>
        <b>${name}: ${this.game || 'the game'} is paused.</b> Step out of character and check in
        with each other. Nobody needs to say why.
      </p>
      ${
        shown
          ? html`<p part="by">
              ${this.by} pressed it. Only you can see this. Don’t ask why: if you’re not sure what to
              change, call a break and check in with them in private.
            </p>`
          : nothing
      }
      <slot></slot>
      ${this.error ? html`<p part="error">${this.error}</p>` : nothing}
      ${
        this.mayLift || this.by
          ? html`<div class="acts">
              ${
                this.mayLift
                  ? html`<st-button
                      variant="primary"
                      ?disabled=${this.busy}
                      @click=${() => {
                        if (!this.busy) emit(this, 'st-resume', null)
                      }}
                      >Resume play</st-button
                    >`
                  : nothing
              }
              ${
                this.by
                  ? html`<st-button
                      @click=${() => {
                        this.shown = shown ? undefined : this.by
                      }}
                      >${shown ? 'Hide who pressed it' : 'Show me who pressed it'}</st-button
                    >`
                  : nothing
              }
            </div>`
          : nothing
      }
    </section>`
  }
}

define('st-stop-notice', StStopNotice)
