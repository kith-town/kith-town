// <st-campaign-card>: one campaign as a card, the whole card a link to it.
// Its art (or a wash of the brand colour), its crest, its name, a line about
// it, the game it plays, and at its foot when it meets next or how many seats
// are open, with Kith.town's mark. Kith.town's front page drifts these across
// the screen, and anybody can embed one on their own site.
//
//   <st-campaign-card .campaign=${campaign}></st-campaign-card>
//   <st-campaign-card campaign='{"name":"The Salt Road", …}'></st-campaign-card>
//
// It renders only what it is handed: it never fetches, so a site that shows
// one calls nobody unless it chose to. `campaign` is Kith's public directory
// shape (`/api/v1/directory/campaigns`), which names no people, so the card
// names none either.
//
// `variant` is `public` (the default, this card) or `member`: the Kith.town
// section that leads a campaign's home (its Overview tab, the first thing in
// its main column) on every game site, for the people on its table. It is not a
// link but a collapsible panel in Kith.town's own Lantern colours, whatever the
// site's theme: the next session and who's coming (with the reader's In / Maybe
// / Out, fired as `st-answer` for the site to save and hand back), the Discord
// channel, the sessions after it, the last recap and a button to the campaign
// on Kith.town. Its data is the same `campaign`, with the optional member
// fields filled in; a site's own extras go in its `member` slot, above that
// button. The words are the site's (`open-label`, `next-label`, …).
import { css, html, isServer, nothing, svg } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define, emit } from '../internal/element'
import { relFor } from '../internal/rel'
import { lantern } from '../internal/lantern'
import { tokens } from '../internal/styles'
import {
  KITHTOWN_STAMP_MARK_SMALL,
  KITHTOWN_STAMP_MARK_VIEWBOX
} from '../internal/kithtown-stamp-art'

/** One campaign, as Kith.town shows it to anybody: its public directory entry. */
export interface CampaignCardData {
  readonly slug: string
  readonly name: string
  /** RUNNING, or FORMING (still finding its table). */
  readonly state: 'RUNNING' | 'FORMING'
  /** Takes signups right now. */
  readonly open: boolean
  /** The game it plays: "Daggerheart". */
  readonly system: string | null
  readonly tagline: string | null
  /** The pitch as plain text, shown when there is no tagline. */
  readonly description?: string | null | undefined
  /** Where the card links: the campaign's page. */
  readonly url: string
  /** The art across its top. */
  readonly imageUrl: string | null
  /** The crest, worn over the art. */
  readonly logoUrl: string | null
  /** Unix seconds of its next session, if one is on the calendar. */
  readonly next: number | null
  readonly players: number
  readonly capacity: number | null

  // What only the people on the table see: the `member` variant reads these.

  /** The reader's place at the table: a GM gets "set it up" words where a player would get none. */
  readonly role?: 'gm' | 'player' | undefined
  /** The number of the next session: "Session 12". */
  readonly session?: number | null | undefined
  /** Who is at the table and their answer for the next session. */
  readonly attendance?: readonly CampaignCardSeat[] | undefined
  /** How many said each answer, when the names are not given (`attendance` wins). */
  readonly tally?: CampaignCardTally | undefined
  /**
   * The reader's own answer for the next session. `null` is no answer yet;
   * left out, the reader cannot answer (no session, or not seated) and the
   * buttons are not drawn.
   */
  readonly answer?: CampaignCardAnswer | null | undefined
  /** The table's Discord channel; `null` when it has none yet. */
  readonly channel?: CampaignCardChannel | null | undefined
  /** Unix seconds of the sessions after the next one. */
  readonly upcoming?: readonly number[] | undefined
  /** The last recap; `null` when there is none. */
  readonly recap?: CampaignCardRecap | null | undefined
}

export type CampaignCardVariant = 'public' | 'member'

/** An answer for a session: coming, perhaps, or not. */
export type CampaignCardAnswer = 'in' | 'maybe' | 'out'

/** One person at the table and their answer for the next session. */
export interface CampaignCardSeat {
  readonly name: string
  readonly answer: CampaignCardAnswer | null
}

/** How many answered in, maybe and out. */
export interface CampaignCardTally {
  readonly in: number
  readonly maybe: number
  readonly out: number
}

export interface CampaignCardChannel {
  /** "the-long-haul", without the #; left out, the card says `channel-name-label`. */
  readonly name?: string | null | undefined
  /** The Discord server it is on. */
  readonly server?: string | null | undefined
  readonly url: string
}

export interface CampaignCardRecap {
  readonly session?: number | null | undefined
  /** Plain text; the card shows its first three lines. */
  readonly text: string
}

/** What `st-answer` carries: the answer the reader picked. */
export interface CampaignCardAnswerDetail {
  readonly answer: CampaignCardAnswer
}

const ANSWERS: readonly CampaignCardAnswer[] = ['in', 'maybe', 'out']

/** Seats drawn as squares up to this many; a bigger table gets the count alone. */
const MOST_SQUARES = 12

export class StCampaignCard extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: block;
        color: var(--_ink);
        font: var(--_text-sm) / 1.45 var(--_font-body);
      }
      a.card {
        display: flex;
        flex-direction: column;
        block-size: 100%;
        border: var(--_border) solid var(--_line);
        border-radius: var(--_radius-lg);
        background: var(--_raised);
        color: inherit;
        text-decoration: none;
        overflow: hidden;
        transition: border-color var(--_motion);
      }
      a.card:hover {
        border-color: var(--_line-strong);
      }
      a.card:focus-visible {
        outline: 2px solid var(--_focus);
        outline-offset: 2px;
      }
      .art {
        position: relative;
        block-size: 92px;
        flex: none;
        background: linear-gradient(
          135deg,
          var(--_sunken),
          color-mix(in srgb, var(--_brand) 55%, var(--_sunken))
        );
        background-size: cover;
        background-position: center;
      }
      .state {
        position: absolute;
        inset-block-start: var(--_space-2);
        inset-inline-end: var(--_space-2);
        border-radius: 999px;
        padding: 0 0.7em;
        background: color-mix(in srgb, var(--_sunken) 80%, transparent);
        font-weight: 700;
        line-height: 1.6;
      }
      .state.open {
        background: var(--_brand);
        color: var(--_on-brand);
      }
      .crest {
        position: absolute;
        inset-inline-start: var(--_space-4);
        inset-block-end: -18px;
        display: grid;
        place-items: center;
        inline-size: 40px;
        block-size: 40px;
        border: 2px solid var(--_raised);
        border-radius: 50%;
        background: var(--_sunken);
        color: var(--_brand);
        font: 800 var(--_text-md) / 1 var(--_font-display);
        overflow: hidden;
      }
      .crest img {
        inline-size: 100%;
        block-size: 100%;
        object-fit: cover;
      }
      .words {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--_space-1);
        padding: calc(var(--_space-5) + 2px) var(--_space-4) var(--_space-3);
      }
      h3 {
        margin: 0;
        font: 700 var(--_text-lg) / 1.15 var(--_font-display);
        letter-spacing: -0.02em;
        overflow-wrap: anywhere;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .line {
        margin: 0;
        color: var(--_ink-muted);
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .system {
        align-self: flex-start;
        margin-block-start: var(--_space-1);
        border: var(--_border) solid var(--_brand);
        border-radius: var(--_radius);
        padding: 0 0.5em;
        font-weight: 600;
        line-height: 1.6;
      }
      footer {
        display: flex;
        align-items: center;
        gap: var(--_space-2);
        border-block-start: var(--_border) solid var(--_line);
        padding: var(--_space-2) var(--_space-4);
        font-variant-numeric: tabular-nums;
      }
      .seats {
        display: flex;
        gap: 3px;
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
      .by {
        display: flex;
        align-items: center;
        gap: 0.35em;
        margin-inline-start: auto;
        color: var(--_ink-muted);
        white-space: nowrap;
      }
      .by svg {
        inline-size: 1.15em;
        block-size: 1.15em;
      }
      /* The member variant: Kith's Lantern colours whatever the site's theme. */
      :host([variant='member']) {
        ${lantern}
      }
      section {
        border: 1px solid var(--_line);
        border-radius: 10px;
        background: var(--_raised);
        overflow: hidden;
      }
      section > header {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 10px 10px 14px;
        border-block-end: 1px solid var(--_rule);
        background: var(--_sunken);
      }
      section > header > svg {
        flex: none;
        inline-size: 26px;
        block-size: 26px;
        color: var(--_brand);
      }
      .title {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-inline-size: 0;
      }
      .kith {
        font: 800 16px / 1.3 var(--_font-display);
        letter-spacing: -0.01em;
      }
      .table {
        overflow: hidden;
        color: var(--_ink-muted);
        font: 12px / 1.4 var(--_font-label);
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      button {
        cursor: pointer;
        color: var(--_ink);
        font: 600 14px / 1 var(--_font-body);
      }
      button:focus-visible,
      section a:focus-visible {
        outline: 2px solid var(--_focus);
        outline-offset: 2px;
      }
      .toggle {
        display: grid;
        flex: none;
        place-items: center;
        inline-size: var(--_tap);
        block-size: var(--_tap);
        border: 1px solid var(--_line);
        border-radius: 8px;
        background: transparent;
      }
      .toggle svg {
        inline-size: 16px;
        block-size: 16px;
        transition: transform var(--_motion);
      }
      .toggle[aria-expanded='true'] svg {
        transform: rotate(180deg);
      }
      .peek {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 12px 14px;
      }
      .peek > span:first-child {
        flex: 1;
        min-inline-size: 0;
      }
      .chip {
        border: 1px solid currentColor;
        border-radius: 999px;
        padding: 3px 9px;
        font: 600 12px / 1.2 var(--_font-label);
      }
      .body {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding: 14px;
      }
      .panel {
        display: flex;
        flex-direction: column;
        gap: 10px;
        border: 1px solid var(--_line);
        border-radius: 8px;
        padding: 12px;
        background: var(--_panel);
      }
      .group {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .label {
        color: var(--_ink-muted);
        font: 600 12px / 1.3 var(--_font-label);
      }
      .panel .label {
        color: var(--_label);
      }
      .when {
        font: 700 18px / 1.3 var(--_font-display);
      }
      .muted {
        color: var(--_ink-muted);
      }
      .who {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .who li {
        display: grid;
        place-items: center;
        inline-size: 26px;
        block-size: 26px;
        border-radius: 999px;
        background: transparent;
        box-shadow: inset 0 0 0 1px var(--_line-strong);
        font-size: 11px;
        font-weight: 600;
      }
      .in {
        --_tone: var(--_in);
      }
      .maybe {
        --_tone: var(--_maybe);
      }
      .out {
        --_tone: var(--_out);
      }
      .who li.in,
      .who li.maybe,
      .who li.out {
        box-shadow: none;
        background: var(--_tone);
        color: var(--_on-brand);
      }
      .chip.in,
      .chip.maybe,
      .chip.out {
        color: var(--_tone);
      }
      .answers {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 6px;
      }
      .answers button {
        block-size: var(--_tap);
        border: 1px solid var(--_line);
        border-radius: 8px;
        background: transparent;
      }
      .answers button[aria-pressed='true'] {
        border-color: var(--_tone);
        background: var(--_tone);
        color: var(--_on-brand);
      }
      .channel {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .channel svg {
        flex: none;
        inline-size: 18px;
        block-size: 18px;
        color: var(--_ink-muted);
      }
      .channel > span {
        flex: 1;
        min-inline-size: 0;
        overflow-wrap: anywhere;
      }
      section a {
        color: var(--_link);
        font-weight: 600;
        text-underline-offset: 3px;
      }
      .dates {
        margin: 0;
        padding: 0;
        list-style: none;
        font-variant-numeric: tabular-nums;
      }
      .dates li {
        display: flex;
        justify-content: space-between;
        border-block-start: 1px solid var(--_rule);
        padding: 6px 0;
      }
      .recap {
        margin: 0;
        display: -webkit-box;
        -webkit-line-clamp: 3;
        -webkit-box-orient: vertical;
        overflow: hidden;
        white-space: pre-line;
      }
      section a.go {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        block-size: var(--_tap);
        border-radius: 8px;
        background: var(--_brand);
        color: var(--_on-brand);
        font: 700 14px / 1 var(--_font-body);
        text-decoration: none;
      }
      section a.go svg {
        inline-size: 14px;
        block-size: 14px;
      }
      [hidden] {
        display: none !important;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    campaign: { type: Object },
    variant: { type: String, reflect: true },
    href: { type: String },
    target: { type: String },
    openLabel: { type: String, attribute: 'open-label' },
    runningLabel: { type: String, attribute: 'running-label' },
    formingLabel: { type: String, attribute: 'forming-label' },
    nextLabel: { type: String, attribute: 'next-label' },
    seatLabel: { type: String, attribute: 'seat-label' },
    seatsLabel: { type: String, attribute: 'seats-label' },
    fullLabel: { type: String, attribute: 'full-label' },
    byLabel: { type: String, attribute: 'by-label' },
    closed: { type: Boolean, reflect: true },
    sessionLabel: { type: String, attribute: 'session-label' },
    nothingLabel: { type: String, attribute: 'nothing-label' },
    setUpLabel: { type: String, attribute: 'set-up-label' },
    whoLabel: { type: String, attribute: 'who-label' },
    answerLabel: { type: String, attribute: 'answer-label' },
    inLabel: { type: String, attribute: 'in-label' },
    maybeLabel: { type: String, attribute: 'maybe-label' },
    outLabel: { type: String, attribute: 'out-label' },
    channelLabel: { type: String, attribute: 'channel-label' },
    channelOpenLabel: { type: String, attribute: 'channel-open-label' },
    channelNameLabel: { type: String, attribute: 'channel-name-label' },
    noChannelLabel: { type: String, attribute: 'no-channel-label' },
    comingLabel: { type: String, attribute: 'coming-label' },
    recapLabel: { type: String, attribute: 'recap-label' },
    kithLabel: { type: String, attribute: 'kith-label' },
    scheduleLabel: { type: String, attribute: 'schedule-label' },
    expandLabel: { type: String, attribute: 'expand-label' },
    collapseLabel: { type: String, attribute: 'collapse-label' }
  }

  /** The campaign, as Kith's public directory gives it. Without one the card draws nothing. */
  declare campaign: CampaignCardData | undefined
  declare variant: CampaignCardVariant
  /** Where the card links, when not the campaign's own `url`. */
  declare href: string | undefined
  /** Where the link opens: `_blank` from an embed, so a click leaves the frame. */
  declare target: string | undefined
  /** The tag on a campaign taking signups. */
  declare openLabel: string
  /** The tag on a running one. */
  declare runningLabel: string
  /** The tag on one still forming that takes no signups right now. */
  declare formingLabel: string
  /** Before the date of its next session. */
  declare nextLabel: string
  /** After a count of one open seat, and of several. */
  declare seatLabel: string
  declare seatsLabel: string
  /** A campaign signing up with no seat left. */
  declare fullLabel: string
  /** Beside the Kith.town mark at its foot. */
  declare byLabel: string

  // The member variant's state and words.

  /**
   * Member variant: folded to its header and one line (it starts open). The
   * reader's toggle fires `st-toggle` with `{ open }`.
   */
  declare closed: boolean
  /** Before a session's number: "Session 12". */
  declare sessionLabel: string
  /** When no session is on the calendar. */
  declare nothingLabel: string
  /** Under that, to a GM: how to set one up. */
  declare setUpLabel: string
  /** Names the row of people for a screen reader. */
  declare whoLabel: string
  /** Names the answer buttons for a screen reader. */
  declare answerLabel: string
  declare inLabel: string
  declare maybeLabel: string
  declare outLabel: string
  /** Over the Discord channel. */
  declare channelLabel: string
  /** The link to the channel. */
  declare channelOpenLabel: string
  /** The channel's name when the campaign gives none. */
  declare channelNameLabel: string
  /** To a GM, when the table has no channel. */
  declare noChannelLabel: string
  /** Over the sessions after the next. */
  declare comingLabel: string
  /** Over the last recap, before its session number. */
  declare recapLabel: string
  /** The button to the campaign on Kith.town. */
  declare kithLabel: string
  /** That button for a GM with nothing scheduled. */
  declare scheduleLabel: string
  /** The toggle's name, closed and open. */
  declare expandLabel: string
  declare collapseLabel: string

  constructor() {
    super()
    this.variant = 'public'
    this.openLabel = 'Signing up'
    this.runningLabel = 'Running'
    this.formingLabel = 'Starting soon'
    this.nextLabel = 'Next game'
    this.seatLabel = 'seat open'
    this.seatsLabel = 'seats open'
    this.fullLabel = 'Table full'
    this.byLabel = 'kith.town'
    this.closed = false
    this.sessionLabel = 'Session'
    this.nothingLabel = 'Nothing scheduled yet'
    this.setUpLabel = "Set its day on Kith.town and Kith.town asks the table who's in."
    this.whoLabel = "Who's coming"
    this.answerLabel = 'Your answer'
    this.inLabel = 'In'
    this.maybeLabel = 'Maybe'
    this.outLabel = 'Out'
    this.channelLabel = 'Discord'
    this.channelOpenLabel = 'Open'
    this.channelNameLabel = "The table's channel"
    this.noChannelLabel =
      'No channel yet. Pick one on Kith.town and rolls, reminders and recaps go there.'
    this.comingLabel = 'Coming up'
    this.recapLabel = 'Last recap'
    this.kithLabel = 'Open on Kith.town'
    this.scheduleLabel = 'Schedule it on Kith.town'
    this.expandLabel = 'Show Kith.town'
    this.collapseLabel = 'Hide Kith.town'
  }

  protected override render(): TemplateResult | typeof nothing {
    const game = this.campaign
    if (!game) return nothing
    if (this.variant === 'member') return this.#member(game)
    const line = game.tagline ?? game.description ?? null
    const image = safeUrl(game.imageUrl)
    const art = image ? `background-image: url("${cssString(image)}")` : ''
    return html`<a
      class="card"
      part="card"
      href=${safeUrl(this.href ?? game.url) ?? nothing}
      target=${this.target ?? nothing}
      rel=${relFor(undefined, this.target) ?? nothing}
    >
      <div class="art" part="art" style=${art}>
        <span class=${game.open ? 'state open' : 'state'} part="state"
          >${game.open ? this.openLabel : game.state === 'FORMING' ? this.formingLabel : this.runningLabel}</span
        >
        <span class="crest" part="crest" aria-hidden="true"
          >${game.logoUrl ? html`<img src=${safeUrl(game.logoUrl) ?? nothing} alt="" />` : initial(game.name)}</span
        >
      </div>
      <div class="words" part="words">
        <h3 part="name">${game.name}</h3>
        ${line ? html`<p class="line" part="line">${line}</p>` : nothing}
        ${game.system ? html`<span class="system" part="system">${game.system}</span>` : nothing}
      </div>
      <footer part="foot">${this.#foot(game)}${this.#by()}</footer>
    </a>`
  }

  /** The Kith section: a panel, not a link, that folds to its header and one line. */
  #member(game: CampaignCardData): TemplateResult {
    const open = !this.closed
    const answer = game.answer
    const canAnswer = game.answer !== undefined && game.next !== null
    const gm = game.role === 'gm'
    const go = gm && game.next === null ? this.scheduleLabel : this.kithLabel
    return html`<section part="card" aria-label=${`Kith.town: ${game.name}`}>
      <header part="head">
        ${svg`<svg viewBox=${KITHTOWN_STAMP_MARK_VIEWBOX} fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d=${KITHTOWN_STAMP_MARK_SMALL}></path></svg>`}
        <span class="title"
          ><span class="kith">Kith.town</span><span class="table" part="name">${game.name}</span></span
        >
        <button
          type="button"
          class="toggle"
          part="toggle"
          aria-expanded=${open ? 'true' : 'false'}
          aria-label=${open ? this.collapseLabel : this.expandLabel}
          @click=${this.#toggle}
        >
          ${svg`<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path></svg>`}
        </button>
      </header>
      <div class="peek" part="peek" ?hidden=${open}>
        <span
          >${
            game.next === null
              ? this.nothingLabel
              : html`${this.nextLabel}: <strong>${when(game.next)}</strong>`
          }</span
        >
        ${
          canAnswer && answer
            ? html`<span class=${`chip ${answer}`} part="chip">${this.#word(answer)}</span>`
            : nothing
        }
      </div>
      <div class="body" part="body" ?hidden=${!open}>
        ${this.#next(game, canAnswer, answer ?? null)} ${this.#channel(game, gm)}
        ${
          game.upcoming && game.upcoming.length > 0
            ? html`<div class="group" part="coming">
                <span class="label">${this.comingLabel}</span>
                <ul class="dates">
                  ${game.upcoming.map(
                    at =>
                      html`<li><span>${sessionDay(at)}</span><span class="muted">${time(at)}</span></li>`
                  )}
                </ul>
              </div>`
            : nothing
        }
        ${
          game.recap
            ? html`<div class="group" part="recap">
                <span class="label"
                  >${this.recapLabel}${
                    game.recap.session != null
                      ? ` · ${this.sessionLabel} ${game.recap.session}`
                      : ''
                  }</span
                >
                <p class="recap">${game.recap.text}</p>
              </div>`
            : nothing
        }
        <slot name="member"></slot>
        <a
          class="go"
          part="go"
          href=${safeUrl(this.href ?? game.url) ?? nothing}
          target=${this.target ?? nothing}
          rel=${relFor(undefined, this.target) ?? nothing}
          >${go}${svg`<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3h8v8M13 3 4 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path></svg>`}</a
        >
      </div>
    </section>`
  }

  /** The next session: when, who is coming, and the reader's answer. */
  #next(
    game: CampaignCardData,
    canAnswer: boolean,
    answer: CampaignCardAnswer | null
  ): TemplateResult {
    if (game.next === null) {
      return html`<div class="panel" part="next">
        <span class="label">${this.nextLabel}</span>
        <span class="when">${this.nothingLabel}</span>
        ${game.role === 'gm' ? html`<span class="muted">${this.setUpLabel}</span>` : nothing}
      </div>`
    }
    const seats = game.attendance ?? []
    const tally = game.tally
    const counts = ANSWERS.flatMap(a => {
      const n =
        seats.length === 0 && tally ? tally[a] : seats.filter(seat => seat.answer === a).length
      return n > 0 ? [`${n} ${this.#word(a).toLowerCase()}`] : []
    })
    const sub = [
      game.session != null ? `${this.sessionLabel} ${game.session}` : '',
      counts.join(', ')
    ]
      .filter(Boolean)
      .join(' · ')
    return html`<div class="panel" part="next">
      <span class="label">${this.nextLabel}</span>
      <span class="when">${when(game.next)}</span>
      ${sub ? html`<span class="muted">${sub}</span>` : nothing}
      ${
        seats.length > 0
          ? html`<ul class="who" part="who" aria-label=${this.whoLabel}>
              ${seats.map(seat => {
                const said = seat.answer ? `${seat.name}: ${this.#word(seat.answer)}` : seat.name
                return html`<li class=${seat.answer ?? ''} title=${said}>
                  <span aria-hidden="true">${initials(seat.name)}</span
                  ><span class="visually-hidden">${said}</span>
                </li>`
              })}
            </ul>`
          : nothing
      }
      ${
        canAnswer
          ? html`<div class="answers" part="answers" role="group" aria-label=${this.answerLabel}>
              ${ANSWERS.map(
                a =>
                  html`<button
                    type="button"
                    class=${a}
                    aria-pressed=${answer === a ? 'true' : 'false'}
                    @click=${() => this.#answer(a)}
                  >
                    ${this.#word(a)}
                  </button>`
              )}
            </div>`
          : nothing
      }
    </div>`
  }

  #channel(game: CampaignCardData, gm: boolean): TemplateResult | typeof nothing {
    const channel = game.channel
    if (!channel) {
      return channel === null && gm
        ? html`<div class="group" part="channel">
            <span class="label">${this.channelLabel}</span>
            <span class="muted">${this.noChannelLabel}</span>
          </div>`
        : nothing
    }
    const url = safeUrl(channel.url)
    return html`<div class="group" part="channel">
      <span class="label">${this.channelLabel}</span>
      <div class="channel">
        ${svg`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9h15M4 15h15M10 3 8 21M16 3l-2 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path></svg>`}
        <span
          ><strong>${channel.name || this.channelNameLabel}</strong>${
            channel.server ? html`<span class="muted"> · ${channel.server}</span>` : nothing
          }</span
        >
        ${
          url
            ? html`<a href=${url} target="_blank" rel="noopener noreferrer"
                >${this.channelOpenLabel}</a
              >`
            : nothing
        }
      </div>
    </div>`
  }

  #word(answer: CampaignCardAnswer): string {
    return answer === 'in' ? this.inLabel : answer === 'maybe' ? this.maybeLabel : this.outLabel
  }

  #toggle(): void {
    this.closed = !this.closed
    emit(this, 'st-toggle', { open: !this.closed }, false, false)
  }

  /**
   * Fires `st-answer`. The card shows only the `answer` it is handed, so the
   * site sets the new one on `campaign` (at once, or once it has saved).
   */
  #answer(answer: CampaignCardAnswer): void {
    emit<CampaignCardAnswerDetail>(this, 'st-answer', { answer })
  }

  /** Signing up: the seats. Otherwise: when it meets next, if it is on the calendar. */
  #foot(game: CampaignCardData): TemplateResult | typeof nothing {
    if (game.open && game.capacity !== null) {
      const left = Math.max(0, game.capacity - game.players)
      const words =
        left === 0 ? this.fullLabel : `${left} ${left === 1 ? this.seatLabel : this.seatsLabel}`
      const squares =
        game.capacity <= MOST_SQUARES
          ? html`<span class="seats" part="seats" aria-hidden="true"
              >${Array.from(
                { length: game.capacity },
                (_, i) => html`<i class=${i < game.players ? '' : 'empty'}></i>`
              )}</span
            >`
          : nothing
      return html`${squares}<span>${words}</span>`
    }
    if (game.next !== null) {
      return html`<span part="next">${this.nextLabel} ${day(game.next)}</span>`
    }
    return nothing
  }

  #by(): TemplateResult {
    return html`<span class="by" part="by"
      >${svg`<svg viewBox=${KITHTOWN_STAMP_MARK_VIEWBOX} fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d=${KITHTOWN_STAMP_MARK_SMALL}></path></svg>`}${this.byLabel}</span
    >`
  }
}

/**
 * A table on Kith as a game site's Worker reads it (`ManagedTable` from
 * `@kithtown/client`'s `managedTable`): the fields `memberCampaign` reads.
 */
export interface MemberTable {
  readonly campaignId: string
  readonly name: string
  readonly url: string
  readonly runs: boolean
  readonly next: {
    readonly startsAt: number
    readonly canAnswer: boolean
    readonly myIntent: CampaignCardAnswer | null
    readonly tally: CampaignCardTally
  } | null
  readonly upcoming?: readonly { readonly startsAt: number }[] | undefined
  readonly channel: { readonly guildId: string; readonly channelId: string } | null
  readonly recent: readonly {
    readonly number: number | null
    /** Oldest first, as Kith lists them. */
    readonly recaps: readonly { readonly body: string }[]
  }[]
}

/**
 * A site's Kith table as the member card's `campaign`: next session, tally,
 * the reader's answer (when they may give one), channel, the sessions after
 * it and the newest recap. The public fields it has no word for are left
 * empty; the member card does not draw them. Call it where the card renders:
 * this module defines the element, so a Worker hands the table through instead.
 */
export function memberCampaign(table: MemberTable): CampaignCardData {
  const next = table.next
  const played = table.recent.find(session => session.recaps.length > 0)
  // Kith lists a session's recaps oldest first: the card shows the latest.
  const recap = played?.recaps.at(-1)
  const channel = table.channel
  return {
    slug: table.campaignId,
    name: table.name,
    state: 'RUNNING',
    open: false,
    system: null,
    tagline: null,
    url: table.url,
    imageUrl: null,
    logoUrl: null,
    next: next?.startsAt ?? null,
    players: 0,
    capacity: null,
    role: table.runs ? 'gm' : 'player',
    tally: next?.tally,
    answer: next?.canAnswer ? next.myIntent : undefined,
    channel: channel
      ? { url: `https://discord.com/channels/${channel.guildId}/${channel.channelId}` }
      : null,
    upcoming: table.upcoming?.map(session => session.startsAt),
    recap: played && recap ? { session: played.number, text: recap.body } : null
  }
}

/** A web address (https, http or relative) as it is, or none: never `javascript:` or the like. */
function safeUrl(url: string | null): string | undefined {
  if (!url) return undefined
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url.trim())?.[1]?.toLowerCase()
  return scheme === undefined || scheme === 'https' || scheme === 'http' ? url : undefined
}

/** A URL as it is, with only what could end the CSS string it sits in escaped. */
function cssString(url: string): string {
  return url.replace(/[\\"\n\r\f]/g, ch => `\\${ch.charCodeAt(0).toString(16)} `)
}

/** The first letter of the name, for a crest with no picture. */
function initial(name: string): string {
  return [...name.trim()][0]?.toUpperCase() ?? ''
}

/** "Thu, Dec 18", in the reader's own language and time zone. */
function day(seconds: number): string {
  return new Date(seconds * 1000).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  })
}

/**
 * Rendering with no page to read a zone from: on a server (Lit's own flag is
 * set only under the `node` condition, so a Worker is caught by the missing
 * `document`).
 */
function serverSide(): boolean {
  return isServer || typeof document === 'undefined'
}

/** The date for a member's session; UTC on a server, like `time`. */
function sessionDay(seconds: number): string {
  if (!serverSide()) return day(seconds)
  return new Date(seconds * 1000).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  })
}

/**
 * "7:00 PM", in the reader's own language and time zone. Rendered on a server,
 * which knows neither, it is UTC and says so, until the element upgrades.
 */
function time(seconds: number): string {
  const server = serverSide()
  const at = new Date(seconds * 1000).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    ...(server ? { timeZone: 'UTC' } : {})
  })
  return server ? `${at} UTC` : at
}

/** "Thu, Dec 18 · 7:00 PM". */
function when(seconds: number): string {
  return `${sessionDay(seconds)} · ${time(seconds)}`
}

/** Up to two letters for a person's dot: "Ada Grey" is AG, "rook" is R. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words
  return letters.map(word => [...(word ?? '')][0]?.toUpperCase() ?? '').join('')
}

define('st-campaign-card', StCampaignCard)
