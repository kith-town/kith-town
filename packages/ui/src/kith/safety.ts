// <st-safety>: a campaign's safety tools on a game site's Safety tab, the same
// on every site: what the stop sign does, the campaign's lines and veils, its
// codes of conduct, and a way to tell the GM something. Kith.town keeps all of
// it but the sign, so the element asks the site and the site asks Kith.town.
//
//   element.send = change => fetch(…)
//   <st-safety x-card></st-safety>
//
// `send` is the site's one job: it makes a change (`SafetyChange`), or with null
// only reads, and answers how the tools are now. Reading, null means the campaign isn't
// on Kith.town; after a change, that the change was taken but couldn't be read back.
// It throws an Error whose message is for the reader. Until it is set, the
// element waits.
//
// The stop sign's button is <st-stop-sign>, which floats on the page already:
// this only says what it is for. The slot holds what a site adds about it.
//
// Parts, for the site's own look: section, heading, kind, means, list, line,
// input, note, error, credit, conduct, summary.
import { KITH_SITE, LINE_MAX, SUGGESTION_MAX } from '@kithtown/core/kith'
import type { CampaignSafety, SafetyChange, SafetyLine } from '@kithtown/core/kith'
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define } from '../internal/element'
import { markdown } from '../internal/markdown'
import { tokens } from '../internal/styles'
import '../button'

export type { CampaignSafety, SafetyChange, SafetyLine } from '@kithtown/core/kith'

/** Makes a change on Kith.town, or with null only reads, and answers how it is now. */
export type SafetySend = (change: SafetyChange | null) => Promise<CampaignSafety | null>

const KINDS = [
  { kind: 'line', heading: 'Lines', name: 'Line', means: 'Never in this game.' },
  { kind: 'veil', heading: 'Veils', name: 'Veil', means: 'Fine, as long as it’s out of view.' }
] as const

const credit = (name: string, by: string, href: string): TemplateResult =>
  html`<p class="small" part="credit">
    Based on <a href=${href} target="_blank" rel="noopener">${name}</a> by ${by}.
  </p>`

export class StSafety extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
        align-items: start;
        gap: var(--_space-4);
        color: var(--_ink);
        font: var(--_text-md) / 1.5 var(--_font-body);
      }
      .stack {
        display: grid;
        align-content: start;
        gap: var(--_space-4);
        min-inline-size: 0;
      }
      section,
      form {
        display: grid;
        gap: var(--_space-3);
        min-inline-size: 0;
      }
      section {
        padding: var(--_space-4);
        border: var(--_border) solid var(--_line);
        border-radius: var(--_radius-lg);
        background: var(--_raised);
      }
      h2,
      h3,
      p,
      ul {
        margin: 0;
      }
      h2 {
        font: 700 var(--_text-lg) / 1.25 var(--_font-display);
        text-transform: var(--st-heading-case, none);
      }
      h3 {
        font: 700 var(--_text-md) / 1.3 var(--_font-body);
      }
      a {
        color: inherit;
      }
      .muted,
      .small {
        color: var(--_ink-muted);
      }
      .small {
        font-size: var(--_text-sm);
      }
      .lines {
        padding: 0;
        list-style: none;
      }
      .lines li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--_space-3);
        min-block-size: 2rem;
      }
      .lines span {
        min-inline-size: 0;
        overflow-wrap: break-word;
      }
      label {
        display: grid;
        gap: var(--_space-1);
        font-weight: 600;
      }
      label.pick {
        display: flex;
        align-items: center;
        gap: var(--_space-2);
        min-block-size: var(--_tap);
        font-weight: 400;
      }
      input:not([type]),
      textarea {
        inline-size: 100%;
        min-block-size: var(--_tap);
        padding: var(--_space-2) var(--_space-3);
        border: var(--_border) solid var(--_line-strong);
        border-radius: var(--_radius);
        background: var(--_raised);
        color: var(--_ink);
        font: var(--_text-md) / 1.4 var(--_font-body);
      }
      textarea {
        min-block-size: 5rem;
        resize: vertical;
      }
      fieldset {
        display: flex;
        gap: var(--_space-4);
        margin: 0;
        padding: 0;
        border: 0;
      }
      .acts {
        display: flex;
        flex-wrap: wrap;
        gap: var(--_space-2);
      }
      .error {
        color: var(--_danger-ink);
      }
      .said:empty {
        display: none;
      }
      summary {
        display: list-item;
        min-block-size: 2rem;
        font-weight: 600;
        cursor: pointer;
      }
      .prose {
        display: grid;
        gap: var(--_space-2);
        padding-block: var(--_space-2);
        overflow-wrap: break-word;
      }
      .prose > * {
        margin: 0;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    send: { attribute: false },
    xCard: { type: Boolean, attribute: 'x-card' },
    runner: { type: String },
    runs: { type: Boolean },
    kept: { state: true },
    failed: { state: true },
    busy: { state: true },
    adding: { state: true },
    said: { state: true },
    anonymous: { state: true }
  }

  /** The site's way to Kith.town. Give it the same function while the campaign is the same: a new one reads again. */
  declare send: SafetySend | undefined
  /** The site calls the stop sign the X-Card. */
  declare xCard: boolean
  /** What the game calls whoever runs it. Defaults to "GM". */
  declare runner: string
  /** The reader runs the campaign. */
  declare runs: boolean
  /** What Kith.town last answered; null for a campaign it doesn't have, undefined until read. */
  declare kept: CampaignSafety | null | undefined
  /** Why the last ask failed, under what was asked. */
  declare failed: { readonly at: 'read' | SafetyChange['act']; readonly why: string } | undefined
  declare busy: boolean
  /** The form for a new line is open. */
  declare adding: boolean
  /** What the last change came to, said to a screen reader too. */
  declare said: { readonly at: 'lines' | 'suggest'; readonly words: string } | undefined
  declare anonymous: boolean

  constructor() {
    super()
    this.xCard = false
    this.runner = 'GM'
    this.runs = false
    this.busy = false
    this.adding = false
    this.anonymous = true
  }

  /** Counts asks, so an answer that comes after a newer one is dropped. */
  #asks = 0

  // Somebody else may have added a line while this page was out of sight.
  readonly #seen = (): void => {
    if (document.visibilityState === 'visible' && !this.busy) void this.#read()
  }

  override connectedCallback(): void {
    super.connectedCallback()
    document.addEventListener('visibilitychange', this.#seen)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    document.removeEventListener('visibilitychange', this.#seen)
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (!changed.has('send')) return
    // Another campaign's: nothing of the last one stays up.
    this.kept = undefined
    this.said = undefined
    this.failed = undefined
    void this.#read()
  }

  async #read(): Promise<void> {
    if (this.send === undefined) return
    this.#asks += 1
    const ask = this.#asks
    try {
      const kept = await this.send(null)
      if (ask !== this.#asks) return
      this.kept = kept
      if (this.failed?.at === 'read') this.failed = undefined
    } catch (error) {
      // What was read before stays up.
      if (ask === this.#asks && !this.kept) this.failed = { at: 'read', why: whyOf(error) }
    }
  }

  /** Makes a change; true once Kith.town has it. */
  async #change(change: SafetyChange): Promise<boolean> {
    const send = this.send
    if (send === undefined || this.busy) return false
    this.#asks += 1
    const ask = this.#asks
    this.busy = true
    this.failed = undefined
    this.said = undefined
    try {
      const kept = await send(change)
      if (send !== this.send) return false
      if (kept) this.kept = kept
      else if (ask === this.#asks) void this.#read()
      return true
    } catch (error) {
      if (send === this.send) this.failed = { at: change.act, why: whyOf(error) }
      return false
    } finally {
      this.busy = false
    }
  }

  async #addLine(form: HTMLFormElement): Promise<void> {
    const data = new FormData(form)
    const body = String(data.get('body') ?? '').trim()
    const kind = data.get('kind') === 'veil' ? 'veil' : 'line'
    if (body === '' || !(await this.#change({ act: 'add', kind, body }))) return
    this.said = { at: 'lines', words: `Added to the ${kind}s.` }
    form.reset()
  }

  async #remove({ id, body }: SafetyLine): Promise<void> {
    if (!(await this.#change({ act: 'remove', id }))) return
    this.said = { at: 'lines', words: `Removed “${body}”.` }
    // The button that was pressed is gone.
    this.renderRoot.querySelector<HTMLElement>('#lines')?.focus()
  }

  async #suggest(form: HTMLFormElement): Promise<void> {
    const body = String(new FormData(form).get('body') ?? '').trim()
    const { anonymous } = this
    if (body === '' || !(await this.#change({ act: 'suggest', body, anonymous }))) return
    this.said = {
      at: 'suggest',
      words: `Sent to your ${this.runner}${anonymous ? ', with no name on it' : ''}. Thank you.`
    }
    // Only the words: a reset would untick the box while `anonymous` stays true.
    form.querySelector('textarea')!.value = ''
  }

  protected override render(): TemplateResult {
    const { kept, runs } = this
    // Two stacks side by side, so a short card leaves no gap under it. They are fixed, not
    // packed by height: opening a form or a code of conduct moves only what is under it.
    const beside = kept && (runs ? this.#conduct(kept) : this.#lines(kept))
    const other = kept
      ? runs
        ? this.#lines(kept)
        : html`${this.#conduct(kept)}${this.#box()}`
      : this.#waiting()
    return html`<div class="stack">${this.#sign()}${beside ?? nothing}</div>
      <div class="stack">${other}</div>`
  }

  #sign(): TemplateResult {
    const the = this.xCard ? 'X-Card' : 'Stop Sign'
    return html`<section part="section" aria-labelledby="sign">
      <h2 id="sign" part="heading">${this.xCard ? 'X-Card' : 'Stop Sign'}</h2>
      <p>
        ${
          this.runs
            ? html`When somebody presses the ${the}, the game pauses for everyone. Only you can see
              who it was. Don’t ask why: change the scene, or call a break and check in with them in
              private.`
            : html`Press the red button in the corner of the page whenever you need the game to stop.
              It pauses for everyone, and you don’t have to say why. Nobody is told it was you,
              except your ${this.runner}.`
        }
      </p>
      <slot></slot>
      ${credit('the X-Card', 'John Stavropoulos', 'https://tinyurl.com/x-card-rpg')}
    </section>`
  }

  #waiting(): TemplateResult {
    return html`<section part="section" aria-label="Lines and veils, and more">
      ${
        this.failed
          ? html`<p class="error" part="error" role="alert">${this.failed.why}</p>
              <div class="acts">
                <st-button
                  @click=${() => {
                    this.failed = undefined
                    void this.#read()
                  }}
                  >Try again</st-button
                >
              </div>`
          : html`<p class="muted" part="note" role="status">
              ${
                this.kept === null
                  ? 'Lines and veils, the code of conduct and the suggestion box are kept on Kith.town, and this campaign isn’t there yet. Until it is, agree on them out loud before you play.'
                  : 'Loading lines and veils…'
              }
            </p>`
      }
    </section>`
  }

  #lines(kept: CampaignSafety): TemplateResult {
    return html`<section part="section" aria-labelledby="lines">
      <h2 id="lines" part="heading" tabindex="-1">Lines and veils</h2>
      ${KINDS.map(({ kind, heading, means }) => {
        const here = kept.lines.filter(line => line.kind === kind)
        return html`<div>
          <h3 part="kind">${heading}</h3>
          <p class="muted" part="means">${means}</p>
          ${
            here.length === 0
              ? html`<p>None yet.</p>`
              : html`<ul class="lines" part="list">
                  ${here.map(
                    line => html`<li part="line">
                      <span>${line.body}</span>
                      ${
                        kept.runs
                          ? html`<st-button
                              size="sm"
                              label=${`Remove ${line.body}`}
                              ?disabled=${this.busy}
                              @click=${() => void this.#remove(line)}
                              >Remove</st-button
                            >`
                          : nothing
                      }
                    </li>`
                  )}
                </ul>`
          }
        </div>`
      })}
      ${this.#outcome('lines', 'add', 'remove')}
      ${this.adding ? this.#newLine(kept.runs) : this.#opener()}
      ${credit(
        'Lines and Veils',
        'Ron Edwards',
        'https://rpg.stackexchange.com/questions/30906/what-do-the-terms-lines-and-veils-mean'
      )}
    </section>`
  }

  #opener(): TemplateResult {
    return html`<div class="acts">
      <st-button
        @click=${async () => {
          this.adding = true
          await this.updateComplete
          this.renderRoot.querySelector<HTMLElement>('#subject')?.focus()
        }}
        >Add a line or a veil</st-button
      >
    </div>`
  }

  #newLine(runs: boolean): TemplateResult {
    return html`<form
      @submit=${(event: SubmitEvent) => {
        event.preventDefault()
        void this.#addLine(event.currentTarget as HTMLFormElement)
      }}
    >
      <label
        >Subject
        <input id="subject" part="input" name="body" required maxlength=${LINE_MAX} autocomplete="off" />
      </label>
      <fieldset>
        <legend class="visually-hidden">Line or veil</legend>
        ${KINDS.map(
          ({ kind, name }) => html`<label class="pick"
            ><input type="radio" name="kind" value=${kind} ?checked=${kind === 'line'} />${name}</label
          >`
        )}
      </fieldset>
      <p class="small" part="note">
        Everybody in the campaign can read the list. Your ${this.runner} is told there’s a new one,
        but never who added it.${runs ? '' : ` To take one off, ask your ${this.runner}.`}
      </p>
      <div class="acts">
        <st-button type="submit" variant="primary" ?busy=${this.busy}>Add it</st-button>
        <st-button
          @click=${() => {
            this.adding = false
          }}
          >Done</st-button
        >
      </div>
    </form>`
  }

  #conduct({ campaignId, conduct, runs }: CampaignSafety): TemplateResult | typeof nothing {
    const all = [
      ...(conduct.campaign === null
        ? []
        : [{ title: 'For this campaign', body: conduct.campaign }]),
      ...conduct.gms.map(({ name, body }) => ({
        title: `From ${name}, for every campaign they run`,
        body
      }))
    ]
    if (all.length === 0 && !runs) return nothing
    const page = `${KITH_SITE}/tables/${encodeURIComponent(campaignId)}/page`
    return html`<section part="section" aria-labelledby="conduct">
      <h2 id="conduct" part="heading">Code of conduct</h2>
      ${all.length === 0 ? html`<p>None yet.</p>` : nothing}
      ${all.map(
        ({ title, body }) => html`<details part="conduct">
          <summary part="summary">${title}</summary>
          <div class="prose">${markdown(body)}</div>
        </details>`
      )}
      ${
        runs
          ? html`<p class="small" part="note">
              Write
              <a href=${page} target="_blank" rel="noopener">this campaign’s own</a>, or
              <a href="${KITH_SITE}/coc" target="_blank" rel="noopener">yours for every campaign you run</a>,
              on Kith.town.
            </p>`
          : nothing
      }
    </section>`
  }

  #box(): TemplateResult {
    return html`<section part="section" aria-labelledby="box">
      <h2 id="box" part="heading">Suggestion box</h2>
      <form
        @submit=${(event: SubmitEvent) => {
          event.preventDefault()
          void this.#suggest(event.currentTarget as HTMLFormElement)
        }}
      >
        <label
          >Something you loved, or something you’d like to change?
          <textarea part="input" name="body" required maxlength=${SUGGESTION_MAX}></textarea>
        </label>
        <label class="pick"
          ><input
            type="checkbox"
            .checked=${this.anonymous}
            @change=${(event: Event) => {
              this.anonymous = (event.currentTarget as HTMLInputElement).checked
            }}
          />Leave my name off</label
        >
        <p class="small" part="note">
          Only your ${this.runner} reads this.
          ${
            this.anonymous
              ? 'Kith.town keeps no name with it, only the day.'
              : 'Your name goes with it.'
          }
        </p>
        ${this.#outcome('suggest', 'suggest')}
        <div class="acts">
          <st-button type="submit" ?busy=${this.busy}>Send it</st-button>
        </div>
      </form>
      ${credit(
        'Stars and Wishes',
        'Lu Quade',
        'https://www.gauntlet-rpg.com/blog/stars-and-wishes'
      )}
    </section>`
  }

  /** What the last change in a section came to. Its place is always there, so it is read out. */
  #outcome(at: 'lines' | 'suggest', ...acts: readonly SafetyChange['act'][]): TemplateResult {
    const { failed, said } = this
    return html`<p class="said" part="note" role="status">${said?.at === at ? said.words : nothing}</p>
      ${
        failed && acts.some(act => act === failed.at)
          ? html`<p class="error" part="error" role="alert">${failed.why}</p>`
          : nothing
      }`
  }
}

const whyOf = (error: unknown): string =>
  (error instanceof Error && error.message) || 'Kith.town couldn’t be reached. Try again soon.'

define('st-safety', StSafety)
