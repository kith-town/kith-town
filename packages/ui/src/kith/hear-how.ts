// <st-hear-how>: asks a player how they want to hear about sessions, on the
// game site they joined from. One answer covers every campaign they are in on
// Kith.town, which keeps it: the element asks the site and the site asks
// Kith.town (`GET` and `PUT <campaign>/kith/hearing/` of `answerCampaigns`).
//
//   element.send = by => fetch(…)
//   <st-hear-how></st-hear-how>
//
// `send` picks (`HearBy`), or with null only reads, and answers what is picked now; null where
// the campaign isn't on Kith.town. It throws an Error whose message is for the reader.
//
// It draws nothing until it is read, and nothing for somebody who has answered. No answer is
// picked for them. Email with no address on Kith.town asks for one.
//
// Parts, for the site's own look: section, heading, words, actions, error.
import { KITH_SITE } from '@kithtown/core/kith'
import type { CampaignHearing, HearBy } from '@kithtown/core/kith'
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import '../button'
import { StElement, define } from '../internal/element'
import { heading } from '../internal/heading'
import { tokens } from '../internal/styles'

export type { CampaignHearing, HearBy } from '@kithtown/core/kith'

/** Picks how they hear, or with null only reads, and answers what is picked now. */
export type HearingSend = (by: HearBy | null) => Promise<CampaignHearing | null>

export class StHearHow extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: contents;
      }
      section {
        display: grid;
        gap: var(--_space-3);
        color: var(--_ink);
        font: var(--_text-md) / 1.45 var(--_font-body);
      }
      .name,
      p {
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
      .error {
        color: var(--_danger-ink);
      }
      .error:empty {
        display: none;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    send: { attribute: false },
    level: { type: Number },
    now: { state: true },
    picked: { state: true },
    busy: { state: true },
    failed: { state: true }
  }

  /** The site's way to Kith.town. Give it the same function while the campaign is the same: a new one reads again. */
  declare send: HearingSend | undefined
  /** Its heading's level: 2 to 6. Defaults to 2. */
  declare level: number
  /** What Kith.town last answered. */
  declare now: CampaignHearing | null | undefined
  /** They picked just now, so the outcome stays up. */
  declare picked: boolean
  declare busy: boolean
  declare failed: string | undefined

  constructor() {
    super()
    this.level = 2
    this.picked = false
    this.busy = false
  }

  // They add an address in another tab: asked again as they come back, or it would go on asking.
  readonly #back = (): void => {
    if (document.visibilityState === 'visible' && waits(this.now) && !this.busy) void this.#read()
  }

  override connectedCallback(): void {
    super.connectedCallback()
    document.addEventListener('visibilitychange', this.#back)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    document.removeEventListener('visibilitychange', this.#back)
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (!changed.has('send')) return
    this.now = undefined
    this.picked = false
    this.failed = undefined
    void this.#read()
  }

  async #read(): Promise<void> {
    const { send, now: before } = this
    if (send === undefined) return
    try {
      const now = await send(null)
      // A pick made meanwhile is newer.
      if (send !== this.send || before !== this.now || this.busy) return
      // Waiting for an address, they see that the emails start.
      if (waits(before)) this.picked = true
      this.now = now
    } catch {
      // Nobody asked for this: it is asked on their next visit.
    }
  }

  async #pick(by: HearBy): Promise<void> {
    const { send } = this
    if (send === undefined || this.busy) return
    this.busy = true
    this.failed = undefined
    try {
      const now = await send(by)
      if (send !== this.send) return
      this.now = now
      this.picked = true
    } catch (error) {
      if (send === this.send)
        this.failed = error instanceof Error ? error.message : 'Try again in a moment.'
      return
    } finally {
      this.busy = false
    }
    // The button pressed is gone, so the reader is put where the outcome is.
    await this.updateComplete
    this.renderRoot.querySelector<HTMLElement>('[role="status"]')?.focus()
  }

  protected override render(): TemplateResult | typeof nothing {
    const { now } = this
    if (!now || (now.answered && !this.picked)) return nothing
    const waiting = waits(now)
    return html`<section part="section" aria-label="How do you want to hear about sessions?">
      ${heading(this.level, 'How do you want to hear about sessions?')}
      ${now.by !== null && (this.picked || waiting) ? this.#outcome(now, now.by, waiting) : this.#ask(now)}
      <p class="error" part="error" role="alert">${this.failed || nothing}</p>
    </section>`
  }

  #ask(now: CampaignHearing): TemplateResult {
    return html`<p part="words">
        Reminders, date polls, changes and recaps, for every campaign you’re in on Kith.town.
        ${link('/inbox', 'Your Inbox')} has them either way.
      </p>
      <div class="actions" part="actions">
        ${this.#button('email', 'Email me')}
        ${now.discord ? this.#button('discord', 'DM me on Discord') : nothing}
        ${this.#button('here', 'Keep it on Kith.town')}
      </div>`
  }

  #outcome(now: CampaignHearing, by: HearBy, waiting: boolean): TemplateResult {
    const words: Record<HearBy, TemplateResult> = {
      email: waiting
        ? html`Kith.town has no email address of yours. Add one and the emails start.`
        : html`Emails go to ${now.address}.`,
      discord: html`The bot DMs you about every campaign with a Discord server you’re in. Any other
      stays in ${link('/inbox', 'your Inbox')}.`,
      here: html`It all stays in ${link('/inbox', 'your Inbox')}.`
    }
    return html`<p part="words" role="status" tabindex="-1">
        ${words[by]}
        ${waiting ? nothing : html`Change this in ${link('/account', 'your Kith.town account')}.`}
      </p>
      ${
        waiting
          ? html`<div class="actions" part="actions">
              <st-button variant="primary" href=${`${KITH_SITE}/account?add=email`} target="_blank"
                >Add an email address</st-button
              >
              ${this.#button('here', 'Keep it on Kith.town')}
            </div>`
          : nothing
      }`
  }

  #button(by: HearBy, label: string): TemplateResult {
    return html`<st-button ?disabled=${this.busy} @click=${() => this.#pick(by)}>${label}</st-button>`
  }
}

/** They picked email, and there is no address to send it to. */
const waits = (now: CampaignHearing | null | undefined): boolean =>
  now?.by === 'email' && now.address === null

const link = (path: string, words: string): TemplateResult =>
  html`<a href=${KITH_SITE + path} target="_blank" rel="noopener">${words}</a>`

define('st-hear-how', StHearHow)
