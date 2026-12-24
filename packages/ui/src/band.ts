// <st-band>: one sentence across the page with a button beside it, for what the
// page has to say about itself: "Draft restored", "Last Hit Point marked".
//
//   <st-band>Draft restored. <st-button slot="action" size="sm">Start over</st-button></st-band>
//
// `tone` is quiet (the default) or `danger`, one red band as the Stop Sign's.
// Its words are read out when they come. Parts: band, words.
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define } from './internal/element'
import { tokens } from './internal/styles'

export type BandTone = 'quiet' | 'danger'

export class StBand extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: block;
        border-block-end: var(--_border) solid var(--_line);
        background: var(--_sunken);
        color: var(--_ink);
        font: 600 var(--_text-sm) / 1.4 var(--_font-body);
      }
      :host([tone='danger']) {
        /* The button in it is drawn on red. */
        --st-brand: var(--_on-danger);
        --st-on-brand: var(--_danger);
        --st-raised: var(--_danger);
        --st-ink: var(--_on-danger);
        --st-line-strong: var(--_on-danger);
        --_ink: var(--_on-danger);
        border-color: var(--_danger-edge);
        background: var(--_danger);
      }
      .band {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--_space-1) var(--_space-3);
        padding: var(--_space-2) var(--_gutter);
      }
      @media (forced-colors: active) {
        :host([tone='danger']) {
          border-block: 2px solid CanvasText;
        }
      }
      .words {
        flex: 1 1 14rem;
        min-inline-size: 0;
        overflow-wrap: break-word;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    tone: { type: String, reflect: true }
  }

  declare tone: BandTone

  constructor() {
    super()
    this.tone = 'quiet'
  }

  protected override render(): TemplateResult {
    return html`<div class="band" part="band">
      <div class="words" part="words" role="status"><slot></slot></div>
      <slot name="action"></slot>
    </div>`
  }
}

define('st-band', StBand)
