// <st-kithtown-stamp>: the Kith.town stamp, the Kith.town sign (KITH, the round
// table as its dot, TOWN, punched through an enamel plate), which
// every site built on the kit carries in its footer (st-footer draws it between
// Rolls by RANDSUM and JRVS.works), linking to Kith.town itself. One colour,
// currentColor, so it takes the footer's ink; it is 2em tall unless the page
// sets a height. `mark-only` shows the round table alone, for a row too narrow for the sign.
import { css, html, nothing, svg } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define } from './internal/element'
import { relFor } from './internal/rel'
import {
  KITHTOWN_STAMP_MARK,
  KITHTOWN_STAMP_MARK_VIEWBOX,
  KITHTOWN_STAMP_NAME,
  KITHTOWN_STAMP_VIEWBOX
} from './internal/kithtown-stamp-art'

/** Where the stamp links unless `href` says otherwise. */
export const KITHTOWN_HREF = 'https://kith.town'

/** The stamp's accessible name. */
export const KITHTOWN_LABEL = 'Kith.town'

export class StKithTownStamp extends StElement {
  static override styles: CSSResultGroup = css`
    :host {
      display: inline-block;
      block-size: 2em;
      color: inherit;
      line-height: 0;
    }
    :host([hidden]) {
      display: none;
    }
    a {
      display: inline-block;
      block-size: 100%;
      color: inherit;
    }
    a:focus-visible {
      outline: 2px solid currentColor;
      outline-offset: 2px;
    }
    svg {
      display: block;
      block-size: 100%;
      inline-size: auto;
    }
  `

  static override properties: PropertyDeclarations = {
    href: { type: String },
    target: { type: String },
    markOnly: { type: Boolean, attribute: 'mark-only', reflect: true }
  }

  declare href: string
  /** Where the link opens, such as `_blank` on a screen a click must not leave. */
  declare target: string | undefined
  /** Shows only the round-table mark, without "Kith.town". */
  declare markOnly: boolean

  constructor() {
    super()
    this.href = KITHTOWN_HREF
    this.markOnly = false
  }

  protected override render(): TemplateResult {
    return html`<a
      part="link"
      href=${this.href}
      target=${this.target ?? nothing}
      rel=${relFor(undefined, this.target) ?? nothing}
      aria-label=${KITHTOWN_LABEL}
      ><svg
        part="stamp"
        viewBox=${this.markOnly ? KITHTOWN_STAMP_MARK_VIEWBOX : KITHTOWN_STAMP_VIEWBOX}
        fill="currentColor"
        fill-rule="evenodd"
        aria-hidden="true"
        focusable="false"
      >
        ${this.markOnly ? svg`<path d=${KITHTOWN_STAMP_MARK}></path>` : svg`<path d=${KITHTOWN_STAMP_NAME}></path>`}</svg
    ></a>`
  }
}

define('st-kithtown-stamp', StKithTownStamp)
