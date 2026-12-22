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
// shape (`/api/v1/directory/campaigns`), which names no people.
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
import { KITH_ACCOUNT_URL } from '@kithtown/core/kith'
import { css, html, nothing, svg } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define, emit } from '../internal/element'
import { relFor } from '../internal/rel'
import { tokens } from '../internal/styles'
import {
  KITHTOWN_STAMP_MARK_SMALL,
  KITHTOWN_STAMP_MARK_VIEWBOX
} from '../internal/kithtown-stamp-art'
import { day, sessionDay, time, when } from '../internal/campaign-card-dates'
import { memberStyles } from '../internal/campaign-card-member-styles'
import type {
  CampaignCardAnswer,
  CampaignCardData,
  CampaignCardVariant,
  CampaignCardWaiting
} from '../internal/campaign-card-data'

export type {
  CampaignCardAnswer,
  CampaignCardChannel,
  CampaignCardData,
  CampaignCardRecap,
  CampaignCardSeat,
  CampaignCardStanding,
  CampaignCardTally,
  CampaignCardVariant,
  CampaignCardWaiting
} from '../internal/campaign-card-data'
export { memberCampaign } from '../internal/campaign-card-member'
export type { MemberTable } from '../internal/campaign-card-member'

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
    `,
    memberStyles,
    css`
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
    waiting: { type: String },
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
    collapseLabel: { type: String, attribute: 'collapse-label' },
    nowLabel: { type: String, attribute: 'now-label' },
    lockedLabel: { type: String, attribute: 'locked-label' },
    holdLabel: { type: String, attribute: 'hold-label' },
    holdGmLabel: { type: String, attribute: 'hold-gm-label' },
    needsLabel: { type: String, attribute: 'needs-label' },
    countedInLabel: { type: String, attribute: 'counted-in-label' },
    calledOffLabel: { type: String, attribute: 'called-off-label' },
    setUpQuietLabel: { type: String, attribute: 'set-up-quiet-label' },
    remindersLabel: { type: String, attribute: 'reminders-label' },
    remindersHref: { type: String, attribute: 'reminders-href' },
    loadingLabel: { type: String, attribute: 'loading-label' },
    pendingLabel: { type: String, attribute: 'pending-label' },
    awayLabel: { type: String, attribute: 'away-label' },
    unseatedLabel: { type: String, attribute: 'unseated-label' }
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
  /** Names the answer buttons for a screen reader, and leads the reader's answer once they are gone. */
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
  /**
   * Member variant, with no `campaign`: why there is none, so the section keeps
   * its place and says so. A `campaign` always wins.
   */
  declare waiting: CampaignCardWaiting | undefined
  /** In place of `next-label` while the session is being played. */
  declare nowLabel: string
  /** Under a session going ahead whose answers are closed. */
  declare lockedLabel: string
  /** Under a session on hold: to a player, and to a GM. */
  declare holdLabel: string
  declare holdGmLabel: string
  /** After the count of Ins a session is short of. */
  declare needsLabel: string
  /** Over the buttons where silence counts as In, until the reader answers. */
  declare countedInLabel: string
  /** Before the date of a session called off. */
  declare calledOffLabel: string
  /** `set-up-label` for a table with no channel of its own, where Kith.town may ask nobody. */
  declare setUpQuietLabel: string
  /** The link to turn on email reminders, drawn when the table has no channel. */
  declare remindersLabel: string
  declare remindersHref: string
  /** What each `waiting` says; `pending-label` is `setup`'s. */
  declare loadingLabel: string
  declare pendingLabel: string
  declare awayLabel: string
  declare unseatedLabel: string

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
    this.setUpLabel = 'Set its day on Kith.town and Kith.town asks the table who’s in.'
    this.whoLabel = 'Who’s coming'
    this.answerLabel = 'Your answer'
    this.inLabel = 'In'
    this.maybeLabel = 'Maybe'
    this.outLabel = 'Out'
    this.channelLabel = 'Discord'
    this.channelOpenLabel = 'Open'
    this.channelNameLabel = 'The table’s channel'
    this.noChannelLabel =
      'No channel yet. Pick one on Kith.town and rolls, reminders and recaps go there.'
    this.comingLabel = 'Coming up'
    this.recapLabel = 'Last recap'
    this.kithLabel = 'Open on Kith.town'
    this.scheduleLabel = 'Schedule it on Kith.town'
    this.expandLabel = 'Show Kith.town'
    this.collapseLabel = 'Hide Kith.town'
    this.nowLabel = 'On now'
    this.lockedLabel = 'Locked in. Answers are closed.'
    this.holdLabel = 'On hold. It may move or be called off.'
    this.holdGmLabel = 'On hold. Move it or call it off on Kith.town.'
    this.needsLabel = 'more needed for it to go ahead.'
    this.countedInLabel = 'You’re counted in unless you say Out.'
    this.calledOffLabel = 'Called off'
    this.setUpQuietLabel = 'Set its day on Kith.town and it shows here for everyone to answer.'
    this.remindersLabel = 'Get reminders by email'
    this.remindersHref = KITH_ACCOUNT_URL
    this.loadingLabel = 'Asking Kith.town…'
    this.pendingLabel = 'Kith.town is still setting this campaign up. Check back in a minute.'
    this.awayLabel = 'Kith.town isn’t answering right now. Your campaign here still works.'
    this.unseatedLabel = 'You don’t have a seat at this campaign on Kith.town yet.'
  }

  protected override render(): TemplateResult | typeof nothing {
    const game = this.campaign
    if (!game) return this.variant === 'member' ? this.#waiting() : nothing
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

  /** The section with no campaign to show: its header, and why. */
  #waiting(): TemplateResult | typeof nothing {
    const words = {
      loading: this.loadingLabel,
      setup: this.pendingLabel,
      away: this.awayLabel,
      unseated: this.unseatedLabel
    }
    const said = this.waiting && words[this.waiting]
    if (!said) return nothing
    return html`<section part="card" aria-label="Kith.town">
      <header part="head">
        ${stampMark()}<span class="title"><span class="kith">Kith.town</span></span>
      </header>
      <div class="body" part="body">
        <p class="waiting muted" part="waiting" role="status">${said}</p>
      </div>
    </section>`
  }

  /** The Kith section: a panel, not a link, that folds to its header and one line. */
  #member(game: CampaignCardData): TemplateResult {
    const open = !this.closed
    const answer = game.answer
    const canAnswer = game.answer !== undefined && game.next !== null
    const said = game.next === null ? null : canAnswer ? answer : game.said
    const gm = game.role === 'gm'
    const go = gm && game.next === null ? this.scheduleLabel : this.kithLabel
    return html`<section part="card" aria-label=${`Kith.town: ${game.name}`}>
      <header part="head">
        ${stampMark()}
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
              : html`${this.#nextWord(game)}: <strong>${when(game.next)}</strong>`
          }</span
        >
        ${
          said
            ? html`<span class=${`chip ${said}`} part="chip">${this.#word(said)}</span>`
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

  #nextWord(game: CampaignCardData): string {
    return game.standing === 'now' ? this.nowLabel : this.nextLabel
  }

  /** What there is to say about how the next session stands, or nothing. */
  #standing(game: CampaignCardData): string {
    if (game.standing === 'hold') return game.role === 'gm' ? this.holdGmLabel : this.holdLabel
    if (game.standing === 'locked') return this.lockedLabel
    return game.standing === 'short' && game.needs ? `${game.needs} ${this.needsLabel}` : ''
  }

  /** The sessions called off before the next one. */
  #calledOff(game: CampaignCardData): TemplateResult[] {
    return (game.calledOff ?? []).map(
      at => html`<span class="muted" part="called-off">${this.calledOffLabel}: ${when(at)}</span>`
    )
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
        ${
          game.role === 'gm'
            ? html`<span class="muted">${game.channel === null ? this.setUpQuietLabel : this.setUpLabel}</span>`
            : nothing
        }
        ${this.#calledOff(game)}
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
    const standing = this.#standing(game)
    return html`<div class="panel" part="next">
      <span class="label">${this.#nextWord(game)}</span>
      <span class="when">${when(game.next)}</span>
      ${sub ? html`<span class="muted">${sub}</span>` : nothing}
      ${standing ? html`<span part="standing">${standing}</span>` : nothing}
      ${
        !canAnswer && game.said
          ? html`<span part="said">${this.answerLabel}: ${this.#word(game.said)}</span>`
          : nothing
      }
      ${this.#calledOff(game)}
      ${
        canAnswer && answer === null && game.countedIn
          ? html`<span class="muted" part="counted-in">${this.countedInLabel}</span>`
          : nothing
      }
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
      // With no channel of its own a reminder may reach nobody, so whoever sits here is offered email.
      if (channel === undefined || (!gm && !game.seated)) return nothing
      return html`<div class="group" part="channel">
        ${
          gm
            ? html`<span class="label">${this.channelLabel}</span>
                <span class="muted">${this.noChannelLabel}</span>`
            : nothing
        }
        <a href=${safeUrl(this.remindersHref) ?? nothing} target="_blank" rel="noopener noreferrer"
          >${this.remindersLabel}</a
        >
      </div>`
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
      >${stampMark()}${this.byLabel}</span
    >`
  }
}

function stampMark(): TemplateResult {
  return svg`<svg viewBox=${KITHTOWN_STAMP_MARK_VIEWBOX} fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d=${KITHTOWN_STAMP_MARK_SMALL}></path></svg>`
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

/** Up to two letters for a person's dot: "Ada Grey" is AG, "rook" is R. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words
  return letters.map(word => [...(word ?? '')][0]?.toUpperCase() ?? '').join('')
}

define('st-campaign-card', StCampaignCard)
