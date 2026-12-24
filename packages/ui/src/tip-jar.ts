// <st-tip-jar>: the small "Tip jar" link every family site carries, a mug and
// a word, linking to Jrvs's Ko-fi page. One colour, currentColor, so it takes
// the ink around it; st-footer draws it ahead of the stamps, no taller than a
// link. An empty `href` hides it.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define } from './internal/element'
import { relFor } from './internal/rel'
import { ring } from './internal/styles'

/** Where the tip jar links unless `href` says otherwise: Jrvs's Ko-fi, the one salvageunion.io already links. An empty `href` hides it. */
export const TIP_JAR_HREF: string = 'https://ko-fi.com/C3Z82382ZC'

/** The link's words unless `label` says otherwise. */
export const TIP_JAR_LABEL = 'Tip jar'

export class StTipJar extends StElement {
  static override styles: CSSResultGroup = css`
    :host {
      display: inline-flex;
      color: inherit;
    }
    :host([hidden]),
    :host([unset]) {
      display: none;
    }
    a {
      display: inline-flex;
      align-items: center;
      gap: 0.375em;
      color: inherit;
      text-decoration: none;
      line-height: 1.5;
    }
    a:hover {
      text-decoration: underline;
    }
    a:focus-visible {
      ${ring}
    }
    svg {
      inline-size: 1em;
      block-size: 1em;
      flex: none;
    }
  `

  static override properties: PropertyDeclarations = {
    href: { type: String },
    label: { type: String },
    target: { type: String },
    unset: { type: Boolean, reflect: true }
  }

  declare href: string
  declare label: string
  /** Where the link opens, such as `_blank` on a screen a click must not leave. */
  declare target: string | undefined
  /** Set by the element while `href` is empty: it hides. */
  declare unset: boolean

  constructor() {
    super()
    this.href = TIP_JAR_HREF
    this.label = TIP_JAR_LABEL
    this.unset = false
  }

  override willUpdate(): void {
    this.unset = this.href === ''
  }

  protected override render(): TemplateResult | typeof nothing {
    if (this.href === '') return nothing
    return html`<a
      part="link"
      href=${this.href}
      target=${this.target ?? nothing}
      rel=${relFor(undefined, this.target) ?? nothing}
      ><svg
        part="icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M4 8h12v7a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"></path>
        <path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16"></path>
        <path d="M8 3v2M12 3v2"></path></svg
      ><span part="label">${this.label}</span></a
    >`
  }
}

define('st-tip-jar', StTipJar)
