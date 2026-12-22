// <st-managed-by>: one line on a game site's table page saying where the table
// is run. With `name`, the table is managed on Kith and the line links to it
// there; without, it invites the person to run it on kith.town. The default
// slot, if given, replaces the link's words with the site's own.
//
//   <st-managed-by name="The Hollow Crown" href="https://kith.town/table/campaign/42"></st-managed-by>
//   <st-managed-by href="https://kith.town/circles?new"></st-managed-by>
//
// It is a plain link, so a site with Kith switched off simply leaves it out.
import { KITH_SITE } from '@kithtown/core/kith'
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define } from '../internal/element'
import { relFor } from '../internal/rel'
import { tokens } from '../internal/styles'

/** Kith's front door, where an unmanaged table is invited to go. */
export const KITH_HOME: string = `${KITH_SITE}/`

export class StManagedBy extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: block;
        color: var(--_ink-muted);
        font: var(--_text-sm) / 1.45 var(--_font-body);
      }
      p {
        margin: 0;
      }
      a {
        /* The words' own colour: a site's accent may be too pale for text on its ground. */
        color: var(--_ink);
        text-underline-offset: 0.15em;
      }
      a:focus-visible {
        outline: 2px solid var(--_focus);
        outline-offset: 2px;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    name: { type: String },
    href: { type: String },
    target: { type: String }
  }

  /** The table's name on Kith. Unset, the table is not managed and the line is an invitation. */
  declare name: string | undefined
  /**
   * Where the link goes: the table on Kith. Unset, an invitation goes to Kith's
   * front door, and a named table is shown without a link.
   */
  declare href: string | undefined
  /** The link's target, such as `_blank`. */
  declare target: string | undefined

  protected override render(): TemplateResult {
    // A cleared attribute reads as null, so test for a value, not for undefined.
    const name = this.name || undefined
    const href = this.href || (name === undefined ? KITH_HOME : undefined)
    // The slot's fallback is the line's own words, so a server render shows them
    // and the site's words, when given, show in their place with no script.
    const words = html`<slot>${name ?? 'Run this campaign on kith.town'}</slot>`
    const target =
      href === undefined
        ? words
        : html`<a
          part="link"
          href=${href}
          target=${this.target || nothing}
          rel=${relFor(undefined, this.target || undefined) ?? nothing}
          >${words}</a
        >`
    return html`<p part="line">${name === undefined ? nothing : 'Run on Kith.town: '}${target}</p>`
  }
}

define('st-managed-by', StManagedBy)
