// <st-jrvs-works-stamp>: the JRVS.works stamp every family site carries in
// its footer, linking to jrvs.works. One colour, currentColor, so it takes
// the footer's ink; it is 2em tall unless the page sets a height.
import { css, html, nothing, svg } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define } from './internal/element'
import { relFor } from './internal/rel'
import { ring } from './internal/styles'
import { STAMP_FRAMED, STAMP_OPEN, STAMP_VIEWBOX } from './internal/stamp-art'

/** `framed` (the default, in a squircle) or `open` (no frame). */
export type StampVariant = 'framed' | 'open'

/** Where the stamp links unless `href` says otherwise. */
export const JRVS_WORKS_HREF = 'https://jrvs.works'

/** The stamp's accessible name. */
export const JRVS_WORKS_LABEL = 'JRVS.works'

export class StJrvsWorksStamp extends StElement {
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
      ${ring}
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
    variant: { type: String, reflect: true }
  }

  declare href: string
  /** Where the link opens, such as `_blank` on a screen a click must not leave. */
  declare target: string | undefined
  declare variant: StampVariant

  constructor() {
    super()
    this.href = JRVS_WORKS_HREF
    this.variant = 'framed'
  }

  protected override render(): TemplateResult {
    const paths = this.variant === 'open' ? STAMP_OPEN : STAMP_FRAMED
    return html`<a
      part="link"
      href=${this.href}
      target=${this.target ?? nothing}
      rel=${relFor(undefined, this.target) ?? nothing}
      aria-label=${JRVS_WORKS_LABEL}
      ><svg part="stamp" viewBox=${STAMP_VIEWBOX} fill="currentColor" aria-hidden="true" focusable="false">
        ${paths.map(d => svg`<path d=${d}></path>`)}
      </svg></a
    >`
  }
}

define('st-jrvs-works-stamp', StJrvsWorksStamp)
