// <st-campaign-row>: a campaign its reader is in, as one row of a list of
// them: a small square picture, its name, when it meets next (or how it
// stands), the game it plays, its seats and how many are open in words (what it played, once it
// has concluded; none on a break that takes nobody), and a mark where its reader runs
// it (`role: 'gm'`). The whole row is a link.
//
//   <st-campaign-row .campaign=${campaign}></st-campaign-row>
//
// `campaign` is what `<st-campaign-card>` takes; for a campaign the reader
// does not know yet, that card. Parts: row, picture, name, next, system, gm, seats, played.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import type { CampaignCardData } from '../internal/campaign-card-data'
import { when } from '../internal/campaign-card-dates'
import { campaignWord, cssString, initial, safeUrl } from '../internal/campaign-card-text'
import { StElement, define } from '../internal/element'
import { heading } from '../internal/heading'
import { seatWords } from '../internal/campaign-card-seats'
import { ring, tokens } from '../internal/styles'

/** Seats drawn as squares up to this many; a bigger table gets the words alone. */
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
      .name {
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
        display: grid;
        justify-items: end;
        gap: var(--_space-1);
        color: var(--_ink-muted);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .squares {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 3px;
        max-inline-size: 57px;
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
    seatLabel: { type: String, attribute: 'seat-label' },
    seatsLabel: { type: String, attribute: 'seats-label' },
    fullLabel: { type: String, attribute: 'full-label' },
    playedLabel: { type: String, attribute: 'played-label' },
    gmLabel: { type: String, attribute: 'gm-label' },
    headingLevel: { type: Number, attribute: 'heading-level' }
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
  /** After how many are left: "1 seat open", "2 seats open". */
  declare seatLabel: string
  declare seatsLabel: string
  /** In place of them, once every seat is taken. */
  declare fullLabel: string
  /** After how many sessions a concluded one played: "14 played". */
  declare playedLabel: string
  /** Marks one its reader runs. */
  declare gmLabel: string
  /** The level its name has among the page's headings, 2 to 6. */
  declare headingLevel: number

  constructor() {
    super()
    this.runningLabel = 'Nothing scheduled yet'
    this.formingLabel = 'Forming'
    this.breakLabel = 'On a break'
    this.endedLabel = 'Concluded'
    this.seatLabel = 'seat open'
    this.seatsLabel = 'seats open'
    this.fullLabel = 'Full'
    this.playedLabel = 'played'
    this.gmLabel = 'GM'
    this.headingLevel = 3
  }

  #stands(game: CampaignCardData): string {
    const word = campaignWord(game)
    if (word === 'concluded') return this.endedLabel
    if (word === 'break') return this.breakLabel
    if (game.next !== null) return when(game.next, this.timeZone)
    return game.state === 'FORMING' ? this.formingLabel : this.runningLabel
  }

  /** Its seats, while they are news to somebody: one that has concluded says what it played. */
  #seats(game: CampaignCardData): TemplateResult | typeof nothing {
    const { capacity, players, played } = game
    if (game.concluded)
      return played
        ? html`<span class="seats" part="played">${played} ${this.playedLabel}</span>`
        : nothing
    if (capacity === null || (game.state === 'HIATUS' && !game.open)) return nothing
    return html`<span class="seats" part="seats"
      >${
        capacity <= MOST_SQUARES
          ? html`<span class="squares" aria-hidden="true"
              >${Array.from(
                { length: capacity },
                (_, i) => html`<i class=${i < players ? '' : 'empty'}></i>`
              )}</span
            >`
          : nothing
      }<span>${seatWords(players, capacity, this)}</span></span
    >`
  }

  protected override render(): TemplateResult | typeof nothing {
    const game = this.campaign
    if (!game) return nothing
    const picture = safeUrl(game.imageUrl) ?? safeUrl(game.logoUrl)
    return html`<a part="row" href=${safeUrl(this.href ?? game.url) ?? nothing}>
      <span
        class="picture"
        part="picture"
        aria-hidden="true"
        style=${picture ? `background-image: url("${cssString(picture)}")` : ''}
        >${picture ? nothing : initial(game.name)}</span
      >
      <span class="words">
        ${heading(this.headingLevel, game.name)}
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
      ${this.#seats(game)}
    </a>`
  }
}

define('st-campaign-row', StCampaignRow)
