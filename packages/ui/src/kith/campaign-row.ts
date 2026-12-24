// <st-campaign-row>: a campaign its reader is in, as one row of a list of
// them: a small square picture, its name, when it meets next (or how it
// stands), the game it plays and its seats, and a mark where its reader runs
// it (`role: 'gm'`). The whole row is a link.
//
//   <st-campaign-row .campaign=${campaign}></st-campaign-row>
//
// `campaign` is what `<st-campaign-card>` takes; for a campaign the reader
// does not know yet, that card. Parts: row, picture, name, next, system, gm, seats.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import type { CampaignCardData } from '../internal/campaign-card-data'
import { when } from '../internal/campaign-card-dates'
import { campaignWord, cssString, initial, safeUrl } from '../internal/campaign-card-text'
import { StElement, define } from '../internal/element'
import { ring, tokens } from '../internal/styles'

/** Seats drawn as squares up to this many; a bigger table gets the count alone. */
const MOST_SQUARES = 8

export class StCampaignRow extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: block;
        color: var(--_ink);
        font: var(--_text-sm) / 1.45 var(--_font-body);
      }
      a {
        display: grid;
        grid-template-columns: 56px minmax(0, 1fr) auto;
        align-items: center;
        gap: var(--_space-1) var(--_space-3);
        padding: var(--_space-3);
        border: var(--_border) solid var(--_line);
        border-radius: var(--_radius-lg);
        background: var(--_raised);
        color: inherit;
        text-decoration: none;
        transition: border-color var(--_motion);
      }
      a:hover {
        border-color: var(--_line-strong);
      }
      a:focus-visible {
        ${ring}
      }
      .picture {
        display: grid;
        place-items: center;
        inline-size: 56px;
        block-size: 56px;
        border-radius: var(--_radius);
        background: var(--_sunken) center / cover;
        font: 800 var(--_text-lg) / 1 var(--_font-display);
      }
      .words {
        display: grid;
        gap: 2px;
        min-inline-size: 0;
      }
      h3 {
        margin: 0;
        overflow: hidden;
        font: 700 var(--_text-md) / 1.3 var(--_font-display);
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .next {
        font-variant-numeric: tabular-nums;
      }
      .system {
        color: var(--_ink-muted);
      }
      .gm {
        color: var(--_accent);
        font-weight: 600;
      }
      .system + .gm {
        margin-inline-start: var(--_space-2);
      }
      .seats {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 3px;
        max-inline-size: 57px;
        color: var(--_ink-muted);
        font-variant-numeric: tabular-nums;
      }
      .seats i {
        inline-size: 9px;
        block-size: 9px;
        border-radius: 2px;
        background: var(--_success);
      }
      .seats i.empty {
        background: none;
        box-shadow: inset 0 0 0 1px var(--_line-strong);
      }
      @media (forced-colors: active) {
        .seats i {
          border: 1px solid CanvasText;
        }
        .seats i:not(.empty) {
          forced-color-adjust: none;
          background: CanvasText;
        }
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    campaign: { type: Object },
    href: { type: String },
    timeZone: { type: String, attribute: 'time-zone' },
    runningLabel: { type: String, attribute: 'running-label' },
    formingLabel: { type: String, attribute: 'forming-label' },
    breakLabel: { type: String, attribute: 'break-label' },
    endedLabel: { type: String, attribute: 'ended-label' },
    gmLabel: { type: String, attribute: 'gm-label' }
  }

  /** The campaign. Without one the row draws nothing. */
  declare campaign: CampaignCardData | undefined
  /** Where the row links, when not the campaign's own `url`. */
  declare href: string | undefined
  /** The IANA zone its date is in, when not the reader's browser's own. */
  declare timeZone: string | undefined
  /** In place of the date, for one with nothing on the calendar. */
  declare runningLabel: string
  declare formingLabel: string
  declare breakLabel: string
  declare endedLabel: string
  /** Marks one its reader runs. */
  declare gmLabel: string

  constructor() {
    super()
    this.runningLabel = 'Nothing scheduled yet'
    this.formingLabel = 'Forming'
    this.breakLabel = 'On a break'
    this.endedLabel = 'Concluded'
    this.gmLabel = 'GM'
  }

  #stands(game: CampaignCardData): string {
    const word = campaignWord(game)
    if (word === 'concluded') return this.endedLabel
    if (word === 'break') return this.breakLabel
    if (game.next !== null) return when(game.next, this.timeZone)
    return game.state === 'FORMING' ? this.formingLabel : this.runningLabel
  }

  protected override render(): TemplateResult | typeof nothing {
    const game = this.campaign
    if (!game) return nothing
    const picture = safeUrl(game.imageUrl) ?? safeUrl(game.logoUrl)
    const { capacity, players } = game
    return html`<a part="row" href=${safeUrl(this.href ?? game.url) ?? nothing}>
      <span
        class="picture"
        part="picture"
        aria-hidden="true"
        style=${picture ? `background-image: url("${cssString(picture)}")` : ''}
        >${picture ? nothing : initial(game.name)}</span
      >
      <span class="words">
        <h3 part="name">${game.name}</h3>
        <span class="next" part="next">${this.#stands(game)}</span>
        ${
          game.system || game.role === 'gm'
            ? html`<span
                >${game.system ? html`<span class="system" part="system">${game.system}</span>` : nothing}${
                  game.role === 'gm'
                    ? html`<span class="gm" part="gm">${this.gmLabel}</span>`
                    : nothing
                }</span
              >`
            : nothing
        }
      </span>
      ${
        capacity === null
          ? nothing
          : html`<span class="seats" part="seats"
              >${
                capacity <= MOST_SQUARES
                  ? Array.from(
                      { length: capacity },
                      (_, i) => html`<i class=${i < players ? '' : 'empty'} aria-hidden="true"></i>`
                    )
                  : html`<span aria-hidden="true">${players}/${capacity}</span>`
              }<span class="visually-hidden">${players} of ${capacity} seats taken</span></span
            >`
      }
    </a>`
  }
}

define('st-campaign-row', StCampaignRow)
