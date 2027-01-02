// <st-after-session>: after a session, what is left to do about it. Its GM has one card, to write
// the recap and pick the next date; everybody in the campaign has one line, with the recap and the
// next date once they are there.
//
//   element.session = table.after
//   <st-after-session></st-after-session>
//
// `session` is the `after` of a campaign's Kith side (`ManagedTable`, or the sessions `/v1`
// answers). It draws nothing without one, or with nothing to do or read. Both things are done on
// Kith.town: from a game site its links open beside the page.
//
// Parts, for the site's own look: section, name, actions, line.
import type { SessionAfter } from '@kithtown/core/kith'
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import '../button'
import { day, when } from '../internal/campaign-card-dates'
import { StElement, define } from '../internal/element'
import { heading } from '../internal/heading'
import { tokens } from '../internal/styles'

export type { SessionAfter } from '@kithtown/core/kith'

export class StAfterSession extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: contents;
      }
      section {
        display: grid;
        gap: var(--_space-3);
      }
      section,
      .line {
        color: var(--_ink);
        font: var(--_text-md) / 1.45 var(--_font-body);
      }
      .name,
      .line {
        margin: 0;
      }
      .name {
        font: 700 var(--_text-lg) / 1.25 var(--_font-display);
      }
      a {
        color: inherit;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--_space-2);
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    session: { type: Object },
    level: { type: Number }
  }

  declare session: SessionAfter | null | undefined
  /** The card's heading's level: 2 to 6. Defaults to 2. */
  declare level: number

  constructor() {
    super()
    this.level = 2
  }

  protected override render(): TemplateResult | typeof nothing {
    const { session } = this
    if (!session) return nothing
    return session.writeUrl || session.dateUrl ? this.#todo(session) : this.#line(session)
  }

  #todo({ startsAt, writeUrl, dateUrl }: SessionAfter): TemplateResult {
    const words = `You played ${day(startsAt)}`
    return html`<section part="section" aria-label=${words}>
      ${heading(this.level, words)}
      <div class="actions" part="actions">
        ${writeUrl ? button(writeUrl, 'Write the recap', true) : nothing}
        ${dateUrl ? button(dateUrl, 'Pick the next date', !writeUrl) : nothing}
      </div>
    </section>`
  }

  #line({ startsAt, recap, url, next }: SessionAfter): TemplateResult | typeof nothing {
    if (!recap && next === null) return nothing
    return html`<p class="line" part="line">
      Last session: ${day(startsAt)}.
      ${recap ? html`<a href=${url} target=${target(url)} rel="noopener">Read the recap</a>.` : nothing}
      ${next === null ? nothing : html`Next session: ${when(next)}.`}
    </p>`
  }
}

/** Kith.town's own pages open where they are. */
const target = (url: string): '_blank' | typeof nothing =>
  typeof location !== 'undefined' && new URL(url, location.href).origin === location.origin
    ? nothing
    : '_blank'

const button = (url: string, words: string, first: boolean): TemplateResult =>
  html`<st-button variant=${first ? 'primary' : 'secondary'} href=${url} target=${target(url)}
    >${words}</st-button
  >`

define('st-after-session', StAfterSession)
