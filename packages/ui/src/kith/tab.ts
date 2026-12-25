// <st-kith-tab>: what a game site's Kith.town tab holds, the same on every site
// and for its GM and players alike. Kith.town's own section
// (`<st-campaign-card variant="member">`) with the reader's answer, or in words
// why there is no campaign to show, and its GM's one control: the switch that
// shows the tab to players. It draws what a `KithSideReader` (./side) knows, which the
// site makes, so the page can read the side before this is loaded.
//
//   element.reader = side
//   <st-kith-tab runs runner="Mediator"></st-kith-tab>
//
// The slot is the tab's foot, for what a site adds under it. The words are the
// site's to change (`shown-label`, `setup-label`, …). It wears the site's roles;
// parts: message, error, foot.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import type { CampaignCardAnswer } from '../internal/campaign-card-data'
import { memberCampaign } from '../internal/campaign-card-member'
import { StElement, define } from '../internal/element'
import { tokens } from '../internal/styles'
import type { KithSide, KithSideReader } from './side'
import '../button'
import type { StSwitch } from '../switch'
import '../switch'
import './campaign-card'

export class StKithTab extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--_space-3);
        color: var(--_ink);
        font: var(--_text-md) / 1.5 var(--_font-body);
      }
      p {
        margin: 0;
        max-inline-size: 65ch;
        overflow-wrap: break-word;
      }
      [part='error'] {
        color: var(--_danger-ink);
        /* Clear of what sticks to the window's top, as it is brought into view. */
        scroll-margin-block: 6rem;
      }
      [part='foot'] {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--_space-3);
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    reader: { attribute: false },
    runs: { type: Boolean },
    runner: { type: String },
    setupLabel: { type: String, attribute: 'setup-label' },
    awayLabel: { type: String, attribute: 'away-label' },
    unseatedLabel: { type: String, attribute: 'unseated-label' },
    playsOnLabel: { type: String, attribute: 'plays-on-label' },
    shownLabel: { type: String, attribute: 'shown-label' },
    hiddenLabel: { type: String, attribute: 'hidden-label' },
    againLabel: { type: String, attribute: 'again-label' },
    busy: { state: true },
    error: { state: true },
    switched: { state: true }
  }

  /** The campaign's Kith.town side. Give it the same one while the campaign is the same. */
  declare reader: KithSideReader | undefined
  /** The reader runs the campaign here. */
  declare runs: boolean
  /** What the game calls whoever runs it. Defaults to "GM". */
  declare runner: string
  /** While Kith.town has no campaign for it yet. */
  declare setupLabel: string | undefined
  /** While Kith.town isn't answering. */
  declare awayLabel: string | undefined
  /** When Kith.town won't show this reader the campaign and gives no reason of its own. */
  declare unseatedLabel: string | undefined
  /** After a reason of Kith.town's own. */
  declare playsOnLabel: string
  /** Its GM's switch, and what they are told while it is off. */
  declare shownLabel: string
  declare hiddenLabel: string
  /** The button that reads it once more, after it could not be read. */
  declare againLabel: string
  declare busy: boolean
  declare error: string | undefined
  /** What went wrong was the switch, so it is said under that. */
  declare switched: boolean

  #stop: (() => void) | undefined

  constructor() {
    super()
    this.runs = false
    this.runner = 'GM'
    this.playsOnLabel = 'The campaign here still works.'
    this.shownLabel = 'Show this tab to players'
    this.hiddenLabel =
      'Players don’t see this tab. Kith.town still keeps the campaign’s schedule and recaps.'
    this.againLabel = 'Try again'
    this.busy = false
    this.switched = false
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.#listen()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#stop?.()
    this.#stop = undefined
  }

  #listen(): void {
    this.#stop?.()
    this.#stop = this.reader?.subscribe(() => this.requestUpdate())
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has('reader') || changed.get('reader') === undefined) return
    // Another campaign's: nothing said of the last one stays up.
    this.error = undefined
    this.busy = false
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('reader') && this.isConnected) this.#listen()
    // Over the card, so a reader scrolled to the answer buttons is past it.
    if (changed.has('error') && this.error !== undefined)
      this.renderRoot.querySelector('[part="error"]')?.scrollIntoView?.({ block: 'nearest' })
  }

  /** One change at a time; why it was not taken is said, and the last saved state is drawn again. */
  async #change(work: (reader: KithSideReader) => Promise<void>, switched = false): Promise<void> {
    const { reader } = this
    if (reader === undefined || this.busy) {
      this.requestUpdate()
      return
    }
    this.busy = true
    this.error = undefined
    this.switched = switched
    try {
      await work(reader)
    } catch (error) {
      if (reader === this.reader)
        this.error = error instanceof Error ? error.message : String(error)
    } finally {
      if (reader === this.reader) this.busy = false
    }
  }

  readonly #answer = (event: CustomEvent<{ readonly answer: CampaignCardAnswer }>): void => {
    // The tab saves it: the site hears of the new side from the reader.
    event.stopPropagation()
    void this.#change(reader => reader.answer(event.detail.answer))
  }

  readonly #show = (event: Event): void => {
    const shown = (event.currentTarget as StSwitch).checked
    // It moves once that is saved.
    event.preventDefault()
    event.stopPropagation()
    void this.#change(reader => reader.hide(!shown), true)
  }

  protected override render(): TemplateResult | typeof nothing {
    const { side, failed } = this.reader?.snapshot() ?? {}
    // Hidden, players have no tab: only its GM is told, and gets the way back.
    if (side?.hidden && !this.runs) return nothing
    const control = this.#control(side)
    const error =
      this.error === undefined ? nothing : html`<p part="error" role="alert">${this.error}</p>`
    const under = this.switched && control !== nothing
    return html`${under ? nothing : error}${side ? this.#side(side) : this.#unread(failed)}
    <div part="foot">${control}<slot></slot></div>${under ? error : nothing}`
  }

  #unread(failed: string | undefined): TemplateResult {
    if (failed === undefined)
      return html`<st-campaign-card variant="member" waiting="loading"></st-campaign-card>`
    return html`<p part="error" role="alert">${failed}</p>
      <div>
        <st-button size="sm" ?disabled=${this.busy} @click=${() => this.#change(reader => reader.again())}>${this.againLabel}</st-button>
      </div>`
  }

  #side(side: KithSide): TemplateResult {
    if (side.hidden) return this.#message(this.hiddenLabel)
    if (side.off)
      return this.#message(`This campaign was taken off Kith.town. ${this.playsOnLabel}`)
    if (side.table)
      return html`<st-campaign-card
        variant="member"
        .campaign=${memberCampaign(side.table)}
        @st-answer=${this.#answer}
      ></st-campaign-card>`
    if (side.why === undefined)
      return this.#message('This campaign’s schedule is kept somewhere else.')
    return this.#message(this.#whyNot(side))
  }

  #message(words: string): TemplateResult {
    return html`<p part="message">${words}</p>`
  }

  #whyNot({ why, says }: KithSide): string {
    const missing = 'so its schedule and recaps don’t show here.'
    if (why === 'setup')
      return (
        this.setupLabel ??
        `This campaign isn’t on Kith.town yet. If it’s new, give it a minute. If not, its ${this.runner} needs to sign in at kith.town.`
      )
    if (why === 'away')
      return (
        this.awayLabel ??
        'Kith.town is down, so the schedule and recaps aren’t here. Everything else works.'
      )
    if (says) return `${says} ${this.playsOnLabel}`
    if (this.unseatedLabel) return this.unseatedLabel
    return this.runs
      ? `Kith.town isn’t showing you this campaign as its ${this.runner}, ${missing} ${this.playsOnLabel}`
      : `Kith.town isn’t showing you this campaign, so you may not have a seat there. Ask your ${this.runner}. ${this.playsOnLabel}`
  }

  #control(side: KithSide | undefined): TemplateResult | typeof nothing {
    if (!this.runs || !this.reader?.canHide || side === undefined || side.off) return nothing
    return html`<st-switch
      .checked=${side.hidden !== true}
      ?disabled=${this.busy}
      @change=${this.#show}
      >${this.shownLabel}</st-switch
    >`
  }
}

define('st-kith-tab', StKithTab)
