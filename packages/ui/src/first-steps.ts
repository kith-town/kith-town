// <st-first-steps>: what to do first in something new, such as a campaign just
// made or just joined: a short list whose steps tick off as they are done, and
// which goes away once they all are. The steps and their words are the site's,
// and so is knowing which are done.
//
//   <st-first-steps heading="You’re in" .steps=${[
//     { id: 'join', label: 'Join the campaign', done: true },
//     { id: 'character', label: 'Bring a character', href: '/build/', detail: '2 of 4 players have one' }
//   ]}></st-first-steps>
//
// A step still to do is a link to its `href`, or a button that fires `st-step`
// with its `id`; one marked `waits` is only words, for what somebody else does.
// The slot is a line under the heading. It has
// `finished` once there is nothing left. Parts: heading, intro, list, step.
import { css, html, nothing, svg } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define, emit } from './internal/element'
import { tokens } from './internal/styles'

export interface FirstStep {
  readonly id: string
  /** What to do, as an order: "Invite your players". */
  readonly label: string
  /** How far along it is, in a few words: "2 of 4 players have one". */
  readonly detail?: string | undefined
  readonly done?: boolean | undefined
  /** Where it is done. Without one its press fires `st-step`. */
  readonly href?: string | undefined
  /** Nothing for this reader to press: somebody else does it. */
  readonly waits?: boolean | undefined
}

/** `st-step`: a step without an `href` was pressed. */
export type StStepEvent = CustomEvent<{ readonly id: string }>

export class StFirstSteps extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: block;
        color: var(--_ink);
        font: var(--_text-md) / 1.45 var(--_font-body);
      }
      /* Nothing left to do: no gap where it was either. */
      :host([finished]) {
        display: none;
      }
      section {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--_space-2);
      }
      h2 {
        margin: 0;
        font: 700 var(--_text-lg) / 1.25 var(--_font-display);
      }
      ol {
        display: grid;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      li {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        align-items: center;
        column-gap: var(--_space-3);
        min-block-size: var(--_tap);
        padding-block: var(--_space-2);
        border-block-start: var(--_border) solid var(--_line);
      }
      svg {
        inline-size: 1.25rem;
        block-size: 1.25rem;
        fill: none;
        stroke: var(--_line-strong);
        stroke-width: 1.5;
      }
      .done svg {
        stroke: var(--_success);
        stroke-width: 2;
      }
      .done .label,
      .detail {
        color: var(--_ink-muted);
      }
      .detail {
        display: block;
        font-size: var(--_text-sm);
      }
      a,
      button {
        /* As tall as a finger, whatever the row adds round it. */
        display: inline-block;
        padding: var(--_space-2) 0;
        margin: calc(-1 * var(--_space-2)) 0;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        font-weight: 600;
        text-align: start;
        text-decoration: underline;
        text-underline-offset: 0.2em;
        cursor: pointer;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    heading: { type: String },
    steps: { type: Array },
    doneLabel: { type: String, attribute: 'done-label' }
  }

  declare heading: string
  /** In the order to do them. With none, or all of them done, it draws nothing. */
  declare steps: readonly FirstStep[] | undefined
  /** Said to a screen reader after a step that is done. */
  declare doneLabel: string

  constructor() {
    super()
    this.heading = 'First steps'
    this.steps = []
    this.doneLabel = 'done'
  }

  get #finished(): boolean {
    return (this.steps ?? []).every(step => step.done)
  }

  protected override updated(): void {
    this.toggleAttribute('finished', this.#finished)
  }

  protected override render(): TemplateResult | typeof nothing {
    if (this.#finished) return nothing
    return html`<section aria-labelledby="heading">
      <h2 id="heading" part="heading">${this.heading}</h2>
      <slot part="intro"></slot>
      <ol part="list" role="list">${this.steps?.map(step => this.#step(step))}</ol>
    </section>`
  }

  #step(step: FirstStep): TemplateResult {
    return html`<li part="step" class=${step.done ? 'done' : ''}>
      <svg viewBox="0 0 20 20" aria-hidden="true">${
        step.done ? svg`<path d="m4 10.5 4 4 8-9" />` : svg`<circle cx="10" cy="10" r="7.5" />`
      }</svg>
      <span>${this.#label(step)}${
        step.detail ? html`<span class="detail">${step.detail}</span>` : nothing
      }</span>
    </li>`
  }

  #label(step: FirstStep): TemplateResult {
    if (step.done)
      return html`<span class="label">${step.label}<span class="visually-hidden">, ${this.doneLabel}</span></span>`
    if (step.waits) return html`<span class="label">${step.label}</span>`
    if (step.href !== undefined) return html`<a href=${step.href}>${step.label}</a>`
    return html`<button type="button" @click=${() => emit(this, 'st-step', { id: step.id })}>${step.label}</button>`
  }
}

define('st-first-steps', StFirstSteps)
