// <st-status>: a state in a word, with a dot in its tone: "Runs", "On hold",
// "Forming". The site's word goes in the slot; `tone` picks the colour from the
// role tokens. It is text, not a pill, so it sits in a row, a table cell or a
// heading without adding height.
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define } from './internal/element'
import { tokens } from './internal/styles'

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'brand'

export class StStatus extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: inline-flex;
        align-items: center;
        gap: 0.45em;
        color: var(--_tone);
        font: 600 var(--_text-sm) / 1.3 var(--_font-body);
        white-space: nowrap;
        --_tone: var(--_ink-muted);
      }
      :host([tone='success']) {
        --_tone: var(--_success);
      }
      :host([tone='warning']) {
        --_tone: var(--_warning);
      }
      :host([tone='danger']) {
        --_tone: var(--_danger-ink);
      }
      :host([tone='brand']) {
        --_tone: var(--_brand);
      }
      [part='dot'] {
        flex: none;
        inline-size: 0.55em;
        block-size: 0.55em;
        border-radius: 50%;
        background: currentColor;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    tone: { type: String, reflect: true }
  }

  declare tone: StatusTone

  constructor() {
    super()
    this.tone = 'neutral'
  }

  protected override render(): TemplateResult {
    return html`<span part="dot" aria-hidden="true"></span><span part="label"><slot></slot></span>`
  }
}

define('st-status', StStatus)
