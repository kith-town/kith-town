// <st-page>: the page shell. A header slot, the main column and a footer slot,
// on the ground colour and the theme's texture. The column is `width` wide and
// centred; the header and footer span the page. At `page` width the column is
// the site's frame (--st-frame inside --st-gutter), the same as st-footer's, so
// a header laid out on frame.css lines up with both.
//
// With `native`, the site's own header, <main> and footer go in the default
// slot, in order, and stay in the page: the element adds no landmark and draws
// no ground, ink or type, only the shell (a screen tall, <main> taking the
// spare height). Each part fills the page's width, less its margins, so one the
// site caps and centres (max-width, auto margins) keeps that width: a flex item
// with auto margins would shrink to its content. The same layout is `@kithtown/ui/page.css`, so a site that
// links that needs no script for it.
//
// On paper the shell is a plain block: a sheet is no screen.
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define } from './internal/element'
import { tokens } from './internal/styles'

/** The main column's width: `prose` (42rem), `page` (the site's frame, `--st-frame`, 72rem unless set; the default) or `full`. */
export type PageWidth = 'prose' | 'page' | 'full'

export class StPage extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: flex;
        flex-direction: column;
        min-block-size: 100dvh;
        background: var(--_ground) var(--_texture);
        color: var(--_ink);
        font: var(--_text-md) / 1.55 var(--_font-body);
      }
      main {
        flex: 1;
        inline-size: min(100% - 2 * var(--_gutter), var(--_width, var(--_frame)));
        margin-inline: auto;
        padding-block: var(--_space-5) var(--_space-6);
      }
      :host([width='prose']) {
        --_width: 42rem;
      }
      :host([width='full']) main {
        inline-size: 100%;
        padding-inline: var(--_gutter);
      }
      :host([native]) {
        background: none;
        color: inherit;
        font: inherit;
      }
      :host([native]) ::slotted(:is(header, main, footer, [data-main])) {
        inline-size: -moz-available;
        inline-size: -webkit-fill-available;
        inline-size: stretch;
      }
      :host([native]) ::slotted(:is(main, [data-main])) {
        flex: 1 0 auto;
      }
      @media print {
        :host {
          display: block;
          min-block-size: 0;
        }
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    width: { type: String, reflect: true },
    native: { type: Boolean, reflect: true }
  }

  declare width: PageWidth
  /** The site's own header, `<main>` and footer in the slot; the element is the layout alone. */
  declare native: boolean

  constructor() {
    super()
    this.width = 'page'
    this.native = false
  }

  protected override render(): TemplateResult {
    if (this.native)
      return html`<slot name="header"></slot><slot></slot><slot name="footer"></slot>`
    return html`<slot name="header"></slot>
      <main part="main"><slot></slot></main>
      <slot name="footer"></slot>`
  }
}

define('st-page', StPage)
