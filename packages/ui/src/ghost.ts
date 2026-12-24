// <st-ghost>: soft bars where words will be, while they load. The bars are as
// tall as lines of the text around them, so the block they stand in keeps its
// height when the words come.
//
//   <st-ghost lines="3" heading></st-ghost>
//   <st-ghost box style="--st-ghost-width: 8rem; --st-ghost-height: 44px"></st-ghost>   a button, a picture
//
// It holds its space from the first paint and shows its bars after half a second, so a
// quick answer never flashes them. `--st-ghost-delay` changes that wait: 0s for a
// second ghost that takes over from one already showing. In static HTML, link
// `@kithtown/ui/ghost.css` and it draws before any script has run. A screen reader hears `label` once: give the
// first ghost of a page one and the rest `label=""`. `--st-ghost` is the bars'
// colour, a step off the surface they stand on, light or dark.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define } from './internal/element'
import { tokens } from './internal/styles'

/** While the page's own ghosts are taken over: they have been waiting since it loaded. */
let taking = true

export class StGhost extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: block;
        font: inherit;
        /* Drawn on a server, it already has these bars: not ghost.css's as well. */
        block-size: auto !important;
        background: none !important;
        animation: none !important;
      }
      :host::before {
        content: none !important;
      }
      :host([box]) {
        display: inline-block;
        vertical-align: middle;
        inline-size: var(--st-ghost-width, var(--_tap));
        max-inline-size: 100%;
      }
      .line {
        display: flex;
        align-items: center;
        block-size: 1lh;
        inline-size: var(--st-ghost-width, 100%);
        max-inline-size: 100%;
      }
      .line.last {
        inline-size: var(--st-ghost-width, 62%);
      }
      .heading {
        font: 700 var(--_text-lg) / 1.25 var(--_font-display);
        inline-size: var(--st-ghost-width, 45%);
        margin-block-end: var(--_space-2);
      }
      .bar,
      .box {
        border-radius: var(--_radius);
        background: var(--st-ghost, color-mix(in srgb, currentColor 12%, transparent));
        /* Unseen at first, its space kept: a quick answer never flashes it. */
        animation:
          come 200ms var(--_wait) both,
          breathe 1.8s calc(var(--_wait) + 200ms) ease-in-out infinite;
        /* Below nothing once it has shown already: it goes on from there. */
        --_wait: calc(var(--st-ghost-delay, 500ms) - var(--_waited, 0ms));
      }
      .bar {
        block-size: 0.75em;
        inline-size: 100%;
      }
      .box {
        display: block;
        inline-size: 100%;
        block-size: var(--st-ghost-height, var(--_tap));
      }
      @keyframes come {
        from {
          opacity: 0;
        }
      }
      @keyframes breathe {
        50% {
          opacity: 0.5;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .bar,
        .box {
          animation: come 1ms var(--_wait) both;
        }
      }
      @media (forced-colors: active) {
        .bar,
        .box {
          forced-color-adjust: none;
          background: GrayText;
        }
      }
      @media print {
        :host,
        :host([box]) {
          display: none;
        }
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    lines: { type: Number },
    heading: { type: Boolean },
    box: { type: Boolean, reflect: true },
    label: { type: String }
  }

  /** How many lines of text it stands for. Default 1. */
  declare lines: number
  /** A taller bar first, where a heading will be. */
  declare heading: boolean
  /** One block in place of lines, `--st-ghost-width` by `--st-ghost-height`. */
  declare box: boolean
  /** What a screen reader hears. Defaults to "Loading…"; empty says nothing. */
  declare label: string

  /** How long the page had shown it before this script took it over, in milliseconds. */
  readonly #waited: number

  constructor() {
    super()
    this.#waited = taking && this.isConnected ? Math.round(performance.now()) : 0
    this.lines = 1
    this.heading = false
    this.box = false
    this.label = 'Loading…'
  }

  protected override render(): TemplateResult {
    const count = Math.max(0, Math.min(50, Math.floor(Number(this.lines) || 0)))
    const waited = this.#waited > 0 ? `--_waited: ${this.#waited}ms` : nothing
    return html`${
      this.label ? html`<span class="visually-hidden" role="status">${this.label}</span>` : nothing
    }${
      this.box
        ? html`<span class="box" style=${waited} part="bar" aria-hidden="true"></span>`
        : html`<div style=${waited} aria-hidden="true">
            ${this.heading ? html`<div class="line heading"><div class="bar" part="bar"></div></div>` : nothing}
            ${Array.from(
              { length: count },
              (_, i) =>
                html`<div class=${count > 1 && i === count - 1 ? 'line last' : 'line'}><div class="bar" part="bar"></div></div>`
            )}
          </div>`
    }`
  }
}

define('st-ghost', StGhost)
taking = false
