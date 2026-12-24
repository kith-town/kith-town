// <st-box>: the kit's one surface. A bordered panel on the raised colour, with
// an optional label tab on top (the "box label" both SRD sites draw). Use it
// for everything that is not an SRD entity; a site draws its entities itself.
//
// With `native`, the site's own panel goes in the slot (or the host wears the
// site's own classes) and the element draws nothing: no border, ground, ink,
// label tab or padding. The host stays a block (a site's class may set its
// display), so it keeps a box: an `id` on it is still a link target. A site
// whose panels have a look of their own says they are the kit's box without
// the kit's look, and needs no script for it.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define, spaceRules } from './internal/element'
import type { Space } from './internal/element'

/** A step of the kit's spacing scale, 0 to 6. */
export type { Space } from './internal/element'
import { tokens } from './internal/styles'

/** The surface colour: `raised` (the default), `sunken`, `ground` or `brand`. */
export type BoxTone = 'raised' | 'sunken' | 'ground' | 'brand'

export class StBox extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: block;
        border: var(--_border) solid var(--_line);
        border-radius: var(--_radius-lg);
        background: var(--_raised);
        color: var(--_ink);
        --_pad: var(--_space-4);
      }
      :host([tone='sunken']) {
        background: var(--_sunken);
      }
      :host([tone='ground']) {
        background: var(--_ground) var(--_texture);
      }
      :host([tone='brand']) {
        background: var(--_brand);
        color: var(--_on-brand);
        border-color: var(--_brand);
      }
      :host([flush]) {
        border: 0;
        border-radius: 0;
      }
      :host([native]) {
        border: 0;
        border-radius: 0;
        background: none;
        color: inherit;
      }
      .label {
        display: block;
        padding: var(--_space-2) var(--_space-4);
        border-block-end: var(--_border) solid var(--_line);
        font: 700 var(--_text-sm) / 1.3 var(--_font-display);
        letter-spacing: 0.02em;
        color: var(--_ink-muted);
      }
      :host([tone='brand']) .label {
        color: inherit;
        border-color: currentColor;
      }
      .body {
        padding: var(--_pad);
      }
    `,
    spaceRules('pad', '--_pad')
  ]

  static override properties: PropertyDeclarations = {
    label: { type: String },
    tone: { type: String, reflect: true },
    pad: { type: Number, reflect: true },
    flush: { type: Boolean, reflect: true },
    native: { type: Boolean, reflect: true }
  }

  /** A short heading drawn as a tab across the top. */
  declare label: string | undefined
  declare tone: BoxTone
  /** Inner padding, 0 to 6. Defaults to 4. */
  declare pad: Space | undefined
  /** No border or rounding: for a box that fills its parent. */
  declare flush: boolean
  /** The site's own panel in the slot; the element draws nothing (no label tab either). */
  declare native: boolean

  constructor() {
    super()
    this.tone = 'raised'
    this.flush = false
    this.native = false
  }

  protected override render(): TemplateResult {
    if (this.native) return html`<slot></slot>`
    return html`${this.label ? html`<span class="label" part="label">${this.label}</span>` : nothing}<div
        class="body"
        part="body"
      ><slot></slot></div>`
  }
}

define('st-box', StBox)
