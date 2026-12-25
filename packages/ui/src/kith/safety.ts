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
// The list is read again every minute while the page is in sight, so what one site
// changes shows on the others.
//
// The stop sign's button is <st-stop-sign>, which floats on the page already:
// this only says what it is for. The slot holds what a site adds about it. The slots
// `conduct` and `box` take a site's own code of conduct and suggestion box instead of these, there
// whether or not the list could be read.
//
// Parts, for the site's own look: section, heading, kind, means, list, line,
// input, note, error, credit, conduct, summary, starters.
import { KITH_SITE, LINE_MAX, SUGGESTION_MAX } from '@kithtown/core/kith'
import type { CampaignSafety, SafetyChange, SafetyLine } from '@kithtown/core/kith'
import { html, nothing } from 'lit'
import { repeat } from 'lit/directives/repeat.js'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define } from '../internal/element'
import { markdown } from '../internal/markdown'
import { look } from '../internal/safety-look'
import { tokens } from '../internal/styles'
import '../button'

export type { CampaignSafety, SafetyChange, SafetyLine } from '@kithtown/core/kith'

/** Makes a change on Kith.town, or with null only reads, and answers how it is now. */
export type SafetySend = (change: SafetyChange | null) => Promise<CampaignSafety | null>

const KINDS = [
  { kind: 'line', heading: 'Lines', name: 'Line', means: 'Never in this campaign.' },
  { kind: 'veil', heading: 'Veils', name: 'Veil', means: 'Fine, as long as it’s out of view.' }
] as const

/** Subjects people often keep out, to start from: a press puts one in the field. */
const STARTERS = [
  'Harm to children',
  'Harm to animals',
  'Sexual violence',
  'Torture',
  'Self-harm',
  'Real-world bigotry',
  'Body horror',
  'Spiders'
] as const

/** How often the list is read again while the page is in sight. */
const READ_EVERY_MS = 60_000

const credit = (name: string, by: string, href: string): TemplateResult =>
  html`<p class="small" part="credit">
    Based on <a href=${href} target="_blank" rel="noopener">${name}</a> by ${by}.
  </p>`

export class StSafety extends StElement {
  static override styles: CSSResultGroup = [tokens, look]

  static override properties: PropertyDeclarations = {
    send: { attribute: false },
    xCard: { type: Boolean, attribute: 'x-card' },
    runner: { type: String },
    runs: { type: Boolean },
    kept: { state: true },
    failed: { state: true },
    busy: { state: true },
    editing: { state: true },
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
  /** The id of the one its GM is changing. */
  declare editing: string | undefined
  /** What the last change came to, said to a screen reader too. */
  declare said:
    | {
        readonly at: 'lines' | 'suggest'
        readonly words: string
        /** The one just taken off, which can be put back. */
        readonly undo?: SafetyLine
      }
    | undefined
  declare anonymous: boolean

  constructor() {
    super()
    this.xCard = false
    this.runner = 'GM'
    this.runs = false
    this.busy = false
    this.anonymous = true
  }

  /** Counts asks, so an answer that comes after a newer one is dropped. */
  #asks = 0

  #every: ReturnType<typeof setInterval> | undefined

  // Somebody else may have changed the list, here or on another site. Not under a GM who is
  // changing one: its row could move away from what they are typing.
  readonly #seen = (): void => {
    if (document.visibilityState === 'visible' && !this.busy && this.editing === undefined)
      void this.#read()
  }

  override connectedCallback(): void {
    super.connectedCallback()
    document.addEventListener('visibilitychange', this.#seen)
    this.#every = setInterval(this.#seen, READ_EVERY_MS)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    document.removeEventListener('visibilitychange', this.#seen)
    clearInterval(this.#every)
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed)
    // Taken off elsewhere while its form was open: nothing is being changed any more.
    if (changed.has('kept') && !this.kept?.lines.some(line => line.id === this.editing))
      this.editing = undefined
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (!changed.has('send')) return
    // Another campaign's: nothing of the last one stays up.
    this.kept = undefined
    this.said = undefined
    this.failed = undefined
    this.editing = undefined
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

  async #addLine(form: HTMLFormElement, kind: SafetyLine['kind']): Promise<void> {
    if (!form.reportValidity()) return
    const field = form.querySelector('input')!
    const body = field.value.trim()
    if (body === '' || !(await this.#change({ act: 'add', kind, body }))) return
    // Kith.town keeps the stricter of two: a veil that is a line already stays a line.
    const same = this.kept?.lines.find(line => line.body.toLowerCase() === body.toLowerCase())
    const stays = same !== undefined && same.kind !== kind
    this.said = {
      at: 'lines',
      words: stays ? `“${same.body}” is a line already, so it stays one.` : `Added to the ${kind}s.`
    }
    // Ready for the next.
    field.value = ''
    field.focus()
  }

  async #edit(line: SafetyLine, form: HTMLFormElement): Promise<void> {
    const data = new FormData(form)
    const body = String(data.get('body') ?? '').trim()
    const kind = data.get('kind') === 'veil' ? 'veil' : 'line'
    if (body === '') return
    if (body !== line.body || kind !== line.kind) {
      if (!(await this.#change({ act: 'change', id: line.id, kind, body }))) return
      this.said = { at: 'lines', words: 'Saved.' }
    }
    await this.#shut(line.id)
  }

  /** Closes the form of one, and puts the keyboard back on its row. */
  async #shut(id: string): Promise<void> {
    this.editing = undefined
    await this.#focus(`[data-line="${id}"] st-button`)
  }

  async #remove(line: SafetyLine): Promise<void> {
    if (!(await this.#change({ act: 'remove', id: line.id }))) return
    this.said = { at: 'lines', words: `Removed “${line.body}”.`, undo: line }
    // The button that was pressed is gone.
    await this.#focus('#undo')
  }

  async #putBack(line: SafetyLine): Promise<void> {
    const { kind, body } = line
    if (!(await this.#change({ act: 'add', kind, body }))) {
      // Not back yet: the way back stays.
      this.said = { at: 'lines', words: `Removed “${body}”.`, undo: line }
      return
    }
    this.said = { at: 'lines', words: `“${body}” is back.` }
    await this.#focus('#lines')
  }

  async #focus(selector: string): Promise<void> {
    await this.updateComplete
    const found = this.renderRoot.querySelector<HTMLElement>(selector)
    // A button takes the focus only once it has drawn itself.
    if (found && 'updateComplete' in found) await found.updateComplete
    found?.focus()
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
    // packed by height: opening a form moves only what is under it.
    return html`<div class="stack">${kept ? this.#lines(kept) : this.#waiting()}</div>
      <div class="stack">
        ${this.#sign()}
        <slot name="conduct">${kept ? this.#conduct(kept) : nothing}</slot>
        ${runs ? nothing : html`<slot name="box">${kept ? this.#box() : nothing}</slot>`}
      </div>`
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
                  ${repeat(
                    here,
                    line => line.id,
                    line => html`<li part="line" data-line=${line.id}>
                      ${kept.runs && this.editing === line.id ? this.#editor(line) : this.#line(line, kept.runs)}
                    </li>`
                  )}
                </ul>`
          }
        </div>`
      })}
      <div class="acts">
        ${this.#outcome('lines', 'add', 'remove')}
        ${
          this.said?.undo
            ? html`<st-button
                id="undo"
                size="sm"
                ?disabled=${this.busy}
                @click=${() => {
                  const undo = this.said?.undo
                  if (undo) void this.#putBack(undo)
                }}
                >Undo</st-button
              >`
            : nothing
        }
      </div>
      ${this.#newLine(kept)}
      ${credit(
        'Lines and Veils',
        'Ron Edwards',
        'https://rpg.stackexchange.com/questions/30906/what-do-the-terms-lines-and-veils-mean'
      )}
    </section>`
  }

  #line(line: SafetyLine, runs: boolean): TemplateResult {
    return html`<span>${line.body}</span>
      ${
        runs
          ? html`<st-button
                size="sm"
                variant="quiet"
                label=${`Edit ${line.body}`}
                ?disabled=${this.busy}
                @click=${async () => {
                  this.failed = undefined
                  this.editing = line.id
                  await this.#focus(`[data-line="${line.id}"] input`)
                }}
                >Edit</st-button
              ><st-button
                size="sm"
                variant="quiet"
                label=${`Remove ${line.body}`}
                ?disabled=${this.busy}
                @click=${() => void this.#remove(line)}
                >Remove</st-button
              >`
          : nothing
      }`
  }

  /** One of them, open for its GM to change its words or which it is. */
  #editor(line: SafetyLine): TemplateResult {
    return html`<form
      aria-label=${`Edit ${line.body}`}
      @submit=${(event: SubmitEvent) => {
        event.preventDefault()
        void this.#edit(line, event.currentTarget as HTMLFormElement)
      }}
    >
      <label
        >Subject
        <input part="input" name="body" required maxlength=${LINE_MAX} autocomplete="off" value=${line.body} />
      </label>
      <fieldset>
        <legend class="visually-hidden">Line or veil</legend>
        ${KINDS.map(
          ({ kind, name }) => html`<label class="pick"
            ><input type="radio" name="kind" value=${kind} ?checked=${kind === line.kind} />${name}</label
          >`
        )}
      </fieldset>
      ${this.#refusal('change')}
      <div class="acts">
        <st-button type="submit" variant="primary" ?busy=${this.busy}>Save</st-button>
        <st-button @click=${() => void this.#shut(line.id)}>Cancel</st-button>
      </div>
    </form>`
  }

  #newLine({ lines, runs }: CampaignSafety): TemplateResult {
    const on = new Set(lines.map(line => line.body.toLowerCase()))
    const starters = STARTERS.filter(one => !on.has(one.toLowerCase()))
    return html`<form
      id="new"
      @submit=${(event: SubmitEvent) => {
        event.preventDefault()
        void this.#addLine(event.currentTarget as HTMLFormElement, 'line')
      }}
    >
      <label
        >Add a subject
        <input id="subject" part="input" name="body" required maxlength=${LINE_MAX} autocomplete="off" />
      </label>
      <div class="acts">
        <st-button type="submit" variant="primary" ?disabled=${this.busy}>Add as a line</st-button>
        <st-button
          ?disabled=${this.busy}
          @click=${(event: Event) =>
            void this.#addLine((event.currentTarget as HTMLElement).closest('form')!, 'veil')}
          >Add as a veil</st-button
        >
      </div>
      ${
        starters.length === 0
          ? nothing
          : html`<details part="starters">
              <summary part="summary">Common ones to start from</summary>
              <div class="acts">
                ${starters.map(
                  one => html`<st-button
                    size="sm"
                    @click=${() => {
                      const field = this.renderRoot.querySelector<HTMLInputElement>('#subject')!
                      field.value = one
                      field.focus()
                    }}
                    >${one}</st-button
                  >`
                )}
              </div>
            </details>`
      }
      <p class="small" part="note">
        Everybody in the campaign can read the list. ${
          runs
            ? 'Nobody is told who added one.'
            : `Your ${this.runner} is told there’s a new one, but never who added it. To change one or take it off, ask your ${this.runner}.`
        }
      </p>
    </form>`
  }

  /** A box for each one somebody has written, and none for one nobody has. */
  #conduct({ campaignId, conduct, runs }: CampaignSafety): TemplateResult[] {
    const page = `${KITH_SITE}/tables/${encodeURIComponent(campaignId)}/page`
    const link = (href: string, words: string): TemplateResult | typeof nothing =>
      runs
        ? html`<p class="small" part="note">
            <a href=${href} target="_blank" rel="noopener">${words}</a>
          </p>`
        : nothing
    const boxes = conduct.gms.map(
      (
        { name, body },
        at
      ) => html`<section part="section conduct" aria-labelledby="gm-${at} from-${at}">
        <h2 id="gm-${at}" part="heading">${this.runner} general code of conduct</h2>
        <p id="from-${at}" class="muted" part="means">From ${name}, for every campaign they run</p>
        <div class="prose">${markdown(body)}</div>
        ${link(`${KITH_SITE}/coc`, 'Edit yours on Kith.town')}
      </section>`
    )
    if (conduct.campaign !== null)
      boxes.push(html`<section part="section conduct" aria-labelledby="conduct">
        <h2 id="conduct" part="heading">Game-specific code of conduct</h2>
        <div class="prose">${markdown(conduct.campaign)}</div>
        ${link(page, 'Edit it on Kith.town')}
      </section>`)
    return boxes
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
    const { said } = this
    return html`<p class="said" part="note" role="status">${said?.at === at ? said.words : nothing}</p>
      ${this.#refusal(...acts)}`
  }

  #refusal(...acts: readonly SafetyChange['act'][]): TemplateResult | typeof nothing {
    const { failed } = this
    return failed && acts.some(act => act === failed.at)
      ? html`<p class="error" part="error" role="alert">${failed.why}</p>`
      : nothing
  }
}

const whyOf = (error: unknown): string =>
  (error instanceof Error && error.message) || 'Kith.town couldn’t be reached. Try again soon.'

define('st-safety', StSafety)
