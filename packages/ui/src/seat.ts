// <st-seat>: one seat at a campaign's table: the character's name, the
// player and a line about the character, the game's numbers in the default
// slot, and buttons at the foot. `you` marks the reader's own seat; `away`
// dims the seat (never its buttons, so "Stand in" stays clear) and says so in
// words. The words for both tags are the site's (`you-label`, `away-label`).
//
//   <st-seat name="Rook" player="Dev" detail="Syndicate Rogue · Level 5" away>
//     <dl>…HP, Stress, Hope…</dl>
//     <st-button slot="actions">Stand in</st-button>
//   </st-seat>
//
// Lay several out with `st-grid`. Style the head with `::part(head)` to give
// it a class colour.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import {
  StElement,
  define,
  slotFilled,
  hasDefaultContent,
  hasSlotted,
  watchChildren
} from './internal/element'
import { tokens } from './internal/styles'

export class StSeat extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: block;
        border: var(--_border) solid var(--_line);
        border-radius: var(--_radius-lg);
        background: var(--_raised);
        color: var(--_ink);
        font: var(--_text-md) / 1.45 var(--_font-body);
        overflow: hidden;
      }
      article {
        display: grid;
        block-size: 100%;
        grid-template-rows: auto 1fr auto;
      }
      header {
        display: grid;
        gap: var(--_space-1);
        padding: var(--_space-3) var(--_space-4);
      }
      .title {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--_space-1) var(--_space-2);
      }
      h3 {
        margin: 0;
        font: 700 var(--_text-md) / 1.3 var(--_font-display);
        overflow-wrap: anywhere;
      }
      .tag {
        border: var(--_border) solid currentColor;
        border-radius: var(--_radius);
        padding: 0 0.4em;
        color: var(--_ink-muted);
        font: 600 var(--_text-sm) / 1.4 var(--_font-body);
        white-space: nowrap;
      }
      .detail {
        margin: 0;
        color: var(--_ink-muted);
        font-size: var(--_text-sm);
        overflow-wrap: anywhere;
      }
      header {
        grid-row: 1;
      }
      footer {
        grid-row: 3;
      }
      .body {
        grid-row: 2;
        padding: 0 var(--_space-4) var(--_space-3);
      }
      footer {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--_space-2);
        border-block-start: var(--_border) solid var(--_line);
        padding: var(--_space-2) var(--_space-4);
      }
      :host([away]) header,
      :host([away]) .body {
        filter: grayscale(1);
        opacity: 0.92;
      }
      /* Most of the dimming is the quieter ink: more transparency than that and
         the small text falls under WCAG AA's contrast. On the head, not the name,
         so a site's own ::part(head) colour still wins. */
      :host([away]) header,
      :host([away]) .body {
        color: var(--_ink-muted);
      }
      [hidden] {
        display: none;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    slots: { type: String },
    name: { type: String },
    player: { type: String },
    detail: { type: String },
    you: { type: Boolean, reflect: true },
    away: { type: Boolean, reflect: true },
    youLabel: { type: String, attribute: 'you-label' },
    awayLabel: { type: String, attribute: 'away-label' },
    hasBody: { state: true },
    hasActions: { state: true }
  }

  /** The character's name. */
  declare name: string
  /** Who plays them. */
  declare player: string | undefined
  /** A line about the character: class, level. */
  declare detail: string | undefined
  /** The reader's own seat. */
  declare you: boolean
  /** The player is away: the seat is dimmed and says so. */
  declare away: boolean
  declare youLabel: string
  declare awayLabel: string
  declare hasBody: boolean | undefined
  declare hasActions: boolean | undefined

  constructor() {
    super()
    this.name = ''
    this.you = false
    this.away = false
    this.youLabel = 'You'
    this.awayLabel = 'Away'
  }

  /** On a server-rendered page, the slots it fills (`default` for the unnamed one); the Astro component sets it. */
  declare slots: string | undefined

  #stop: (() => void) | undefined

  override connectedCallback(): void {
    super.connectedCallback()
    this.#stop = watchChildren(this, () => {
      this.hasBody = hasDefaultContent(this)
      this.hasActions = hasSlotted(this, 'actions')
    })
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#stop?.()
  }

  protected override render(): TemplateResult {
    const line = [this.detail, this.player]
      .filter(part => part !== undefined && part !== '')
      .join(' · ')
    return html`<article part="seat">
      <header part="head">
        <div class="title">
          <h3 part="name">${this.name}</h3>
          ${this.you ? html`<span class="tag" part="tag you">${this.youLabel}</span>` : nothing}
          ${this.away ? html`<span class="tag" part="tag away">${this.awayLabel}</span>` : nothing}
        </div>
        ${line === '' ? nothing : html`<p class="detail" part="detail">${line}</p>`}
      </header>
      <div class="body" part="body" ?hidden=${!slotFilled(this.hasBody, this.slots, 'default')}><slot></slot></div>
      <footer part="actions" ?hidden=${!slotFilled(this.hasActions, this.slots, 'actions')}><slot name="actions"></slot></footer>
    </article>`
  }
}

define('st-seat', StSeat)
