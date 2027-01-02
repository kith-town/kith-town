// <st-roll-list>: a campaign's rolls, the same on every site: whose character,
// what they rolled, what came of it and when, newest first under the day each
// was made, so an old session's are still there to read.
//
//   element.rolls = [{ id, at, who: 'Mira', character: 'Ash', what: 'Agility', result: '17 with Hope' }]
//   <st-roll-list more></st-roll-list>
//
// The page gives it every roll it has read. `more` says there are older ones: its button fires
// `st-more`, and the page reads them, with `busy` on meanwhile, and puts them in `rolls`.
//
// A roll's `action` is a button at its end, for who may press it: `st-roll-action` carries the
// roll's id, and the page takes `action` off once it is done. The slot holds what to say while
// there are no rolls.
//
// Parts, for the site's own look: day, list, roll, name, what, note, result, and `result-<tone>`
// for a roll with a `tone`.
import { css, html, nothing } from 'lit'
import { repeat } from 'lit/directives/repeat.js'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import './button'
import { StElement, define, emit } from './internal/element'
import { tokens } from './internal/styles'

/** One roll as a campaign keeps it. */
export interface RollRow {
  readonly id: string
  /** When, in milliseconds. */
  readonly at: number
  /** Who rolled. */
  readonly who: string
  /** Whose character it was rolled for, where it was for one. */
  readonly character?: string | undefined
  /** What was rolled: "Agility", "Morale". */
  readonly what: string
  readonly result: string
  /** The dice behind it, in a few words. */
  readonly detail?: string | undefined
  /** The site's own word for how it went, one a part name can hold: "hope", "critical". */
  readonly tone?: string | undefined
  /** The campaign's GM rolled it for that character. */
  readonly byGm?: boolean | undefined
  /** A button on this roll, and what it is called aloud, where its words alone don't say. */
  readonly action?: { readonly label: string; readonly name?: string | undefined } | undefined
}

/** What `st-roll-action` carries. */
export interface RollAction {
  readonly id: string
}

export class StRollList extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: block;
        color: var(--_ink);
        font: var(--_text-md) / 1.4 var(--_font-body);
      }
      .all {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--_space-4);
      }
      .day {
        margin: 0 0 var(--_space-1);
        color: var(--_ink-muted);
        font: 600 var(--_text-sm) / 1.4 var(--_font-body);
      }
      ol {
        margin: 0;
        padding: 0;
        list-style: none;
      }
      li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--_space-2) var(--_space-3);
        padding-block: var(--_space-2);
        border-block-end: var(--_border) solid var(--_line);
      }
      li:last-child {
        border-block-end: 0;
      }
      .said,
      .end {
        min-inline-size: 0;
        overflow-wrap: break-word;
      }
      .note {
        display: block;
        color: var(--_ink-muted);
        font-size: var(--_text-sm);
      }
      /* It gives way to nothing, so a short result is not broken inside a word on a phone. */
      .end {
        display: flex;
        flex: none;
        flex-wrap: wrap;
        align-items: center;
        justify-content: end;
        gap: var(--_space-1) var(--_space-3);
        max-inline-size: 55%;
        text-align: end;
      }
      .result {
        min-inline-size: 0;
        font-weight: 700;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    rolls: { attribute: false },
    runner: { type: String },
    more: { type: Boolean },
    busy: { type: Boolean },
    level: { type: Number },
    locale: { type: String },
    said: { state: true }
  }

  /** Every roll read so far, in any order. */
  declare rolls: readonly RollRow[]
  /** What the game calls whoever runs it. Defaults to "GM". */
  declare runner: string
  /** There are older ones to read. */
  declare more: boolean
  /** They are being read. */
  declare busy: boolean
  /** The level of each day's heading: 2 to 6. Defaults to 3. */
  declare level: number
  /** The reader's language, where it is not the browser's. */
  declare locale: string | undefined
  /** The roll that came in last, for a screen reader. */
  declare said: string

  constructor() {
    super()
    this.rolls = []
    this.runner = 'GM'
    this.more = false
    this.busy = false
    this.level = 3
    this.said = ''
  }

  /** The newest roll drawn, so one made since is said aloud and an older page isn't. */
  #newest: number | undefined
  /** Where the pressed button stood among the buttons, until it has gone. */
  #pressed: { readonly id: string; readonly at: number } | undefined

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has('rolls')) return
    const newest = latestFirst(this.rolls)[0]
    if (newest === undefined) return
    if (this.#newest !== undefined && newest.at > this.#newest)
      this.said = `${newest.character ?? newest.who}, ${newest.what}: ${newest.result}`
    this.#newest = Math.max(this.#newest ?? 0, newest.at)
  }

  protected override updated(): void {
    const pressed = this.#pressed
    if (!pressed || this.rolls.some(roll => roll.id === pressed.id && roll.action)) return
    this.#pressed = undefined
    // The button went with its work done: on to the next, or the list.
    const active = (this.renderRoot as ShadowRoot).activeElement
    if (active !== null || document.activeElement !== document.body) return
    const left = [...this.renderRoot.querySelectorAll<HTMLElement>('li st-button')]
    const next =
      left[Math.min(pressed.at, left.length - 1)] ??
      this.renderRoot.querySelector<HTMLElement>('.all')
    next?.focus({ preventScroll: true })
  }

  #act(roll: RollRow, button: HTMLElement): void {
    const all = [...this.renderRoot.querySelectorAll('li st-button')]
    this.#pressed = { id: roll.id, at: all.indexOf(button) }
    emit<RollAction>(this, 'st-roll-action', { id: roll.id })
  }

  protected override render(): TemplateResult {
    const days = this.#days()
    return html`<div class="all" tabindex="-1">
        ${days.length === 0 ? html`<slot></slot>` : nothing}
        ${days.map(
          ({ day, rolls }) => html`<section aria-label=${day}>
            <div class="day" part="day" role="heading" aria-level=${this.level}>${day}</div>
            <ol part="list">
              ${repeat(
                rolls,
                roll => roll.id,
                roll => this.#roll(roll)
              )}
            </ol>
          </section>`
        )}
        ${
          this.more
            ? html`<div>
                <st-button ?busy=${this.busy} @click=${() => this.#older()}>Show older rolls</st-button>
              </div>`
            : nothing
        }
      </div>
      <p class="visually-hidden" role="status">${this.said}</p>`
  }

  #older(): void {
    if (!this.busy) emit(this, 'st-more', null)
  }

  #roll(roll: RollRow): TemplateResult {
    const { character, who, what, result, detail, tone, byGm, action } = roll
    const by = byGm ? `Rolled by the ${this.runner}` : character && character !== who ? who : ''
    const time = new Date(roll.at)
    return html`<li part="roll">
      <span class="said">
        <b part="name">${character ?? who}</b> <span part="what">${what}</span>
        <span class="note" part="note"
          >${by && `${by}, `}<time datetime=${time.toISOString()}
            >${time.toLocaleTimeString(this.locale || undefined, { hour: 'numeric', minute: '2-digit' })}</time
          >${detail ? `, ${detail}` : nothing}</span
        >
      </span>
      <span class="end">
        <span class="result" part=${tone ? `result result-${tone}` : 'result'}>${result}</span>
        ${
          action === undefined
            ? nothing
            : html`<st-button
                size="sm"
                label=${action.name ?? nothing}
                @click=${(event: Event) => this.#act(roll, event.currentTarget as HTMLElement)}
                >${action.label}</st-button
              >`
        }
      </span>
    </li>`
  }

  /** The rolls under the day each was made, both newest first. */
  #days(): readonly { readonly day: string; readonly rolls: readonly RollRow[] }[] {
    const year = new Date().getFullYear()
    const days = new Map<string, RollRow[]>()
    for (const roll of latestFirst(this.rolls)) {
      const at = new Date(roll.at)
      const day = at.toLocaleDateString(this.locale || undefined, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        ...(at.getFullYear() === year ? {} : { year: 'numeric' })
      })
      const of = days.get(day)
      if (of) of.push(roll)
      else days.set(day, [roll])
    }
    return [...days].map(([day, rolls]) => ({ day, rolls }))
  }
}

const latestFirst = (rolls: readonly RollRow[] | undefined): readonly RollRow[] =>
  [...(rolls ?? [])].sort((a, b) => b.at - a.at)

define('st-roll-list', StRollList)
