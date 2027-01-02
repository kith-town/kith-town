// <st-gm-edits>: one line over a player's sheet that says what their GM changed
// on it while they were away.
//
//   element.changes = ['HP', 'Stress']
//   <st-gm-edits></st-gm-edits>
//
// `changes` is what the site calls each thing that changed (`unseenGmEdits` of
// `kithtown/saving/browser` says which edits are new); with none it draws nothing. "See the log"
// fires `st-see`, for the site to open its log, and OK `st-seen`. Either way they have seen it:
// the site calls `sawGmEdits` and takes `changes` away.
//
// Parts, for the site's own look: line, words, actions.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import './button'
import { StElement, define, emit } from './internal/element'
import { tokens } from './internal/styles'

/** More than these and the line only counts the rest. */
const MOST = 4

export class StGmEdits extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: block;
      }
      [part='line'] {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--_space-2) var(--_space-4);
        padding: var(--_space-2) var(--_space-4);
        border: var(--_border) solid var(--_line);
        border-radius: var(--_radius);
        background: var(--_sunken);
        color: var(--_ink);
        font: var(--_text-md) / 1.4 var(--_font-body);
      }
      p {
        flex: 1 1 16rem;
        margin: 0;
      }
      .actions {
        display: flex;
        gap: var(--_space-2);
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    changes: { type: Array },
    runner: { type: String },
    locale: { type: String }
  }

  /** What changed, each as the sheet calls it. */
  declare changes: readonly string[]
  /** What the game calls whoever runs it. Defaults to "GM". */
  declare runner: string
  /** The language of the words in `changes`. Defaults to English. */
  declare locale: string

  constructor() {
    super()
    this.changes = []
    this.runner = 'GM'
    this.locale = 'en'
  }

  protected override render(): TemplateResult | typeof nothing {
    const changes = [...new Set(this.changes ?? [])]
    if (changes.length === 0) return nothing
    const over = changes.length - MOST
    // Never "1 more": that one has a name.
    const named = over > 1 ? [...changes.slice(0, MOST), `${over} more`] : changes
    const list = new Intl.ListFormat(this.locale, { type: 'conjunction' }).format(named)
    return html`<div part="line" role="status">
      <p part="words">While you were away, your ${this.runner} changed ${list}.</p>
      <div class="actions" part="actions">
        <st-button size="sm" @click=${() => emit(this, 'st-see', null)}>See the log</st-button>
        <st-button size="sm" @click=${() => emit(this, 'st-seen', null)}>OK</st-button>
      </div>
    </div>`
  }
}

define('st-gm-edits', StGmEdits)
