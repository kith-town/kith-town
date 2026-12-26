// <st-note>: a boxed aside in running text: an erratum that corrects the
// page, a tip, or a warning. The heading defaults by tone ("Errata", "Note",
// "Warning"); the site's words go in the slot.
//
// `inline` makes it one line of a page instead of a box: the heading becomes
// a small tag (a link, with `href`) and the words follow it, wrapping under
// it on a narrow screen. Style the tag through `::part(tag)`.
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define } from './internal/element'
import { onTone, tokens } from './internal/styles'

export type NoteTone = 'info' | 'errata' | 'warning'

const HEADINGS: Readonly<Record<NoteTone, string>> = {
  info: 'Note',
  errata: 'Errata',
  warning: 'Warning'
}

export class StNote extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: block;
        padding: var(--_space-3) var(--_space-4);
        border: var(--_border) solid var(--_line);
        border-inline-start: 4px solid var(--_tone);
        border-radius: var(--_radius);
        background: var(--_sunken);
        --_tone: var(--_brand);
      }
      :host([tone='errata']) {
        --_tone: var(--_accent);
      }
      :host([tone='warning']) {
        --_tone: var(--_warning);
      }
      :host([inline]) {
        padding: 0;
        border: 0;
        border-radius: 0;
        background: none;
        color: var(--_ink-muted);
        font-size: var(--_text-sm);
      }
      p {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: var(--_space-1) var(--_space-2);
        margin: 0;
      }
      [part='tag'] {
        flex: none;
        padding: 0 var(--_space-2);
        border: var(--_border) solid var(--_tone);
        border-radius: var(--_radius);
        color: var(--_tone);
        font: 700 0.75em / 1.6 var(--_font-body);
        text-decoration: none;
      }
      a[part='tag']:hover {
        background: var(--_tone);
        color: ${onTone(css`var(--_tone)`)};
      }
      strong[part='heading'] {
        display: block;
        margin-block-end: var(--_space-1);
        font: 700 var(--_text-sm) / 1.3 var(--_font-display);
        color: var(--_ink);
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    tone: { type: String, reflect: true },
    heading: { type: String },
    inline: { type: Boolean, reflect: true },
    href: { type: String }
  }

  declare tone: NoteTone
  declare heading: string | undefined
  /** One line of a page, its heading a small tag, rather than a box. */
  declare inline: boolean
  /** With `inline`, where the tag links (the erratum's own page). */
  declare href: string | undefined

  constructor() {
    super()
    this.tone = 'info'
    this.inline = false
  }

  protected override render(): TemplateResult {
    const heading = this.heading ?? HEADINGS[this.tone] ?? 'Note'
    if (this.inline)
      return html`<p part="note">${
        this.href === undefined
          ? html`<strong part="tag">${heading}</strong>`
          : html`<a part="tag" href=${this.href}>${heading}</a>`
      }<span part="body"><slot></slot></span></p>`
    return html`<aside part="note" aria-label=${this.heading ?? HEADINGS[this.tone] ?? 'Note'}>
      <strong part="heading">${this.heading ?? HEADINGS[this.tone] ?? 'Note'}</strong><slot></slot>
    </aside>`
  }
}

define('st-note', StNote)
