// <st-campaign-card>: one campaign as a card, the whole card a link to it.
// Its art (or Kith.town's lattice of seats), its logo or an initial, its name, a line about it,
// the game it plays, and at its foot when it meets next or how many seats are open, with
// Kith.town's mark. Kith.town's front page drifts these; anybody can embed one on their own site.
//
//   <st-campaign-card .campaign=${campaign}></st-campaign-card>
//   <st-campaign-card campaign='{"name":"The Salt Road", …}'></st-campaign-card>
//
// It renders only what it is handed: it never fetches, so a site that shows
// one calls nobody unless it chose to. `campaign` is Kith's public directory
// shape (`/api/v1/directory/campaigns`), which names no people.
//
// `variant` is `public` (the default, this card) or `member`: the Kith.town
// page that fills a campaign's Kith.town tab on every game site, for the people
// on its table. It is not a link, and it never folds. It wears the site's own
// colours and fonts, with only the mark in Kith.town's: a header with the button to the campaign on Kith.town, the
// next session and who's coming (with the reader's In / Maybe / Out, fired as
// `st-answer` for the site to save and hand back) over the last recap, and
// beside them the sessions after it and the Discord channel. Its data is the same `campaign`, with the optional member fields
// filled in; a site's own extras go in its `member` slot, under the recap. The words
// are the site's (`open-label`, `next-label`, …).
import { KITH_ACCOUNT_URL } from '@kithtown/core/kith'
import { css, html, nothing, svg } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define, emit } from '../internal/element'
import { heading } from '../internal/heading'
import { relFor } from '../internal/rel'
import { tokens } from '../internal/styles'
import { stampMark } from '../internal/kithtown-stamp-mark'
import { day, sessionDay, time, when } from '../internal/campaign-card-dates'
import { seatsLeft } from '../internal/campaign-card-seats'
import { campaignWord, cssString, goLabel, safeUrl } from '../internal/campaign-card-text'
import { initial, initials } from '../internal/campaign-card-text'
import { memberStyles } from '../internal/campaign-card-member-styles'
import { publicStyles } from '../internal/campaign-card-public-styles'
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

export class StCampaignCard extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    publicStyles,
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
    timeZone: { type: String, attribute: 'time-zone' },
    openLabel: { type: String, attribute: 'open-label' },
    runningLabel: { type: String, attribute: 'running-label' },
    formingLabel: { type: String, attribute: 'forming-label' },
    endedLabel: { type: String, attribute: 'ended-label' },
    breakLabel: { type: String, attribute: 'break-label' },
    nextLabel: { type: String, attribute: 'next-label' },
    seatLabel: { type: String, attribute: 'seat-label' },
    seatsLabel: { type: String, attribute: 'seats-label' },
    fullLabel: { type: String, attribute: 'full-label' },
    byLabel: { type: String, attribute: 'by-label' },
    mineLabel: { type: String, attribute: 'mine-label' },
    askedLabel: { type: String, attribute: 'asked-label' },
    gmLabel: { type: String, attribute: 'gm-label' },
    playerLabel: { type: String, attribute: 'player-label' },
    playersLabel: { type: String, attribute: 'players-label' },
    waiting: { type: String },
    sessionLabel: { type: String, attribute: 'session-label' },
    nothingLabel: { type: String, attribute: 'nothing-label' },
    concludedLabel: { type: String, attribute: 'concluded-label' },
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
    againLabel: { type: String, attribute: 'again-label' },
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
    unseatedLabel: { type: String, attribute: 'unseated-label' },
    headingLevel: { type: Number, attribute: 'heading-level' }
  }

  /** The campaign, as Kith's public directory gives it. Without one the card draws nothing. */
  declare campaign: CampaignCardData | undefined
  declare variant: CampaignCardVariant
  /** Where the card links, when not the campaign's own `url`. */
  declare href: string | undefined
  /** Where the link opens: `_blank` from an embed, so a click leaves the frame. */
  declare target: string | undefined
  /** The IANA zone its dates are in, when not the reader's browser's own. */
  declare timeZone: string | undefined
  /** The tag on a campaign the reader could join now: accepting signups, a seat free, not theirs already. */
  declare openLabel: string
  /** The tag on a running one. */
  declare runningLabel: string
  /** The tag on one still forming that takes no signups right now. */
  declare formingLabel: string
  /** The tag on one that is on a break. The tag on one that has ended is `ended-label`. */
  declare breakLabel: string
  declare endedLabel: string
  /** Before the date of its next session. */
  declare nextLabel: string
  /** After a count of one open seat, and of several. */
  declare seatLabel: string
  declare seatsLabel: string
  /** A campaign accepting signups with no seat left. */
  declare fullLabel: string
  /** Beside the Kith.town mark at its foot. Empty leaves both out: on Kith.town itself. */
  declare byLabel: string
  /** The tag on a campaign the reader is in (`mine`). */
  declare mineLabel: string
  /** The tag, in place of where it stands, on one the reader asked to join (`asked`). */
  declare askedLabel: string
  /** Before its GM's name (`lead`). */
  declare gmLabel: string
  /** After a count of one player, and of several, where there is room for it. */
  declare playerLabel: string
  declare playersLabel: string

  /** Before a session's number: "Session 12". */
  declare sessionLabel: string
  /** When no session is on the calendar. */
  declare nothingLabel: string
  /** Said for the next session of a campaign that has concluded. */
  declare concludedLabel: string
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
  /** That button for a GM who may play again with a concluded campaign's group. */
  declare againLabel: string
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
  /** The level its name has among the page's headings, 2 to 6. */
  declare headingLevel: number

  constructor() {
    super()
    this.variant = 'public'
    this.openLabel = 'Accepting signups'
    this.runningLabel = 'Running'
    this.formingLabel = 'Forming'
    this.breakLabel = 'On a break'
    this.endedLabel = 'Concluded'
    this.nextLabel = 'Next session'
    this.seatLabel = 'seat open'
    this.seatsLabel = 'seats open'
    this.fullLabel = 'Full'
    this.byLabel = 'kith.town'
    this.mineLabel = 'Yours'
    this.askedLabel = 'You asked to join'
    this.gmLabel = 'GM:'
    this.playerLabel = 'player'
    this.playersLabel = 'players'
    this.sessionLabel = 'Session'
    this.nothingLabel = 'Nothing scheduled yet'
    this.concludedLabel = 'This campaign has concluded.'
    this.setUpLabel = 'Set a day on Kith.town.'
    this.whoLabel = 'Who’s coming'
    this.answerLabel = 'Your answer'
    this.inLabel = 'In'
    this.maybeLabel = 'Maybe'
    this.outLabel = 'Out'
    this.channelLabel = 'Discord'
    this.channelOpenLabel = 'Open'
    this.channelNameLabel = 'The campaign’s channel'
    this.noChannelLabel = 'No channel yet. Pick one on Kith.town for reminders and recaps.'
    this.comingLabel = 'Coming up'
    this.recapLabel = 'Last recap'
    this.kithLabel = 'Open on Kith.town'
    this.scheduleLabel = 'Schedule it on Kith.town'
    this.againLabel = 'Play again with this group'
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
    this.headingLevel = 3
  }

  protected override render(): TemplateResult | typeof nothing {
    const game = this.campaign
    if (!game) return this.variant === 'member' ? this.#waiting() : nothing
    if (this.variant === 'member') return this.#member(game)
    const line = game.tagline ?? game.description ?? null
    const image = safeUrl(game.imageUrl)
    const logo = safeUrl(game.logoUrl)
    const foot = this.#foot(game)
    const word = campaignWord(game)
    const said = {
      open: this.openLabel,
      forming: this.formingLabel,
      running: this.runningLabel,
      break: this.breakLabel,
      concluded: this.endedLabel
    }
    const art = image ? `background-image: url("${cssString(image)}")` : ''
    return html`<a
      class="card"
      part="card"
      href=${safeUrl(this.href ?? game.url) ?? nothing}
      target=${this.target ?? nothing}
      rel=${relFor(undefined, this.target) ?? nothing}
    >
      <div class=${image ? 'art' : 'art bare'} part="art" style=${art}>
        <span class="tags" part="tags">
          ${game.mine ? html`<span class="state" part="mine">${this.mineLabel}</span>` : nothing}
          ${
            game.asked
              ? html`<span class="state asked" part="asked">${this.askedLabel}</span>`
              : html`<span class=${word === 'open' ? 'state open' : 'state'} part="state">${said[word]}</span>`
          }
        </span>
        ${
          logo
            ? html`<img class="logo" part="logo" src=${logo} alt="" />`
            : html`<span class="crest" part="crest" aria-hidden="true">${initial(game.name)}</span>`
        }
      </div>
      <div class="words" part="words">
        ${heading(this.headingLevel, game.name)}
        ${line ? html`<p class="line" part="line">${line}</p>` : nothing}
        ${game.lead ? html`<p class="gm" part="gm">${this.gmLabel} ${game.lead}</p>` : nothing}
        ${game.system ? html`<span class="system" part="system">${game.system}</span>` : nothing}
      </div>
      ${
        foot === nothing && !this.byLabel
          ? nothing
          : html`<footer part="foot">${foot}${this.byLabel ? this.#by() : nothing}</footer>`
      }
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

  /** The Kith page: its header, then the next session and the recap beside what is coming up. */
  #member(game: CampaignCardData): TemplateResult {
    const answer = game.answer
    const canAnswer = game.answer !== undefined && game.next !== null
    const gm = game.role === 'gm'
    const coming = this.#coming(game)
    const channel = this.#channel(game, gm)
    const aside = coming !== nothing || channel !== nothing
    return html`<section part="card" aria-label=${`Kith.town: ${game.name}`}>
      <header part="head">
        ${stampMark()}
        <span class="title"
          ><span class="kith">Kith.town</span><span class="table" part="name">${game.name}</span></span
        >
        <a
          class="go"
          part="go"
          href=${safeUrl(this.href ?? game.url) ?? nothing}
          target=${this.target ?? nothing}
          rel=${relFor(undefined, this.target) ?? nothing}
          >${goLabel(this, game)}${svg`<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3h8v8M13 3 4 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path></svg>`}</a
        >
      </header>
      <div class=${aside ? 'body beside' : 'body'} part="body">
        <div class="column">
          ${this.#next(game, canAnswer, answer ?? null)} ${this.#recap(game)}
          <slot name="member"></slot>
        </div>
        ${aside ? html`<div class="column">${coming} ${channel}</div>` : nothing}
      </div>
    </section>`
  }

  /** The sessions after the next one. */
  #coming(game: CampaignCardData): TemplateResult | typeof nothing {
    if (!game.upcoming || game.upcoming.length === 0) return nothing
    return html`<div class="panel" part="coming">
      <span class="label">${this.comingLabel}</span>
      <ul class="dates">
        ${game.upcoming.map(
          at =>
            html`<li><span>${sessionDay(at, this.timeZone)}</span><span class="muted">${time(at, this.timeZone)}</span></li>`
        )}
      </ul>
    </div>`
  }

  #recap({ recap }: CampaignCardData): TemplateResult | typeof nothing {
    if (!recap) return nothing
    return html`<div class="panel" part="recap">
      <span class="label"
        >${this.recapLabel}${
          recap.session != null ? ` · ${this.sessionLabel} ${recap.session}` : ''
        }</span
      >
      <p class="recap">${recap.text}</p>
    </div>`
  }

  #none(game: CampaignCardData): string {
    return game.concluded ? this.concludedLabel : this.nothingLabel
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
      at =>
        html`<span class="muted" part="called-off">${this.calledOffLabel}: ${when(at, this.timeZone)}</span>`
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
        <span class="when">${this.#none(game)}</span>
        ${
          game.role === 'gm' && !game.concluded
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
      game.sessionName ?? (game.session != null ? `${this.sessionLabel} ${game.session}` : ''),
      counts.join(', ')
    ]
      .filter(Boolean)
      .join(' · ')
    const standing = this.#standing(game)
    return html`<div class="panel" part="next">
      <span class="label">${this.#nextWord(game)}</span>
      <span class="when">${when(game.next, this.timeZone)}</span>
      ${sub ? html`<span class="muted">${sub}</span>` : nothing}
      ${game.note ? html`<span part="note">${game.note}</span>` : nothing}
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
      if (game.concluded || channel === undefined || (!gm && !game.seated)) return nothing
      return html`<div class="panel" part="channel">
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
    return html`<div class="panel" part="channel">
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

  /**
   * Fires `st-answer`. The card shows only the `answer` it is handed, so the
   * site sets the new one on `campaign` (at once, or once it has saved).
   */
  #answer(answer: CampaignCardAnswer): void {
    emit<CampaignCardAnswerDetail>(this, 'st-answer', { answer })
  }

  /** The seats while it signs up, or when it meets next. With no Kith.town mark there is room for both, and the hour. */
  #foot(game: CampaignCardData): TemplateResult | typeof nothing {
    const roomy = !this.byLabel
    const seats =
      game.open && game.capacity !== null ? seatsLeft(game.players, game.capacity, this) : null
    const next =
      game.next !== null && (roomy || !seats)
        ? html`<span part="next">${this.nextLabel} ${roomy ? when(game.next, this.timeZone) : day(game.next, this.timeZone)}</span>`
        : null
    const players =
      roomy && !seats && game.players > 0
        ? html`<span part="players"
            >${game.players} ${game.players === 1 ? this.playerLabel : this.playersLabel}</span
          >`
        : null
    if (!seats && !next && !players) return nothing
    return html`${seats}${next}${players}`
  }

  #by(): TemplateResult {
    return html`<span class="by" part="by"
      >${stampMark()}${this.byLabel}</span
    >`
  }
}

define('st-campaign-card', StCampaignCard)
