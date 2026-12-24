// <st-stop-sign>: the stop sign, the same red button floating at the foot of
// every page of a campaign on every site. Anybody in the campaign may press it,
// any time, with no reason given. It asks once, so a stray tap sends nothing,
// then fires `st-stop`; the page sends the press (to Kith.town, which runs the
// stop sign for every site) and shows the pause with <st-stop-notice>.
//
//   <st-stop-sign game="The Hollow Crown"></st-stop-sign>
//
// With `x-card` it is drawn and named as the X Card, for a site that calls it that.
//
// It floats in the lower left, clear of a sheet's own buttons in the lower
// right. `--st-stop-sign-lift` raises it over a bar at the page's foot.
//
// With `strip`, a phone or tablet gives it solid ground of its own instead: a
// strip along the window's foot, `--st-stop-strip` tall (3.5rem) plus the safe
// area, so nothing is read or pressed under it. The page keeps that much room
// at its end and in its `scroll-padding`. A window too short to spare it
// (under 30rem, or zoomed in) keeps the floating button. The strip's colours
// are `--st-stop-strip-ground` and `--st-stop-strip-line`. What a page puts in its
// `tools` slot stands at the strip's right end, and shows only there.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, emit } from './internal/element'
import { stopColours } from './internal/stop'
import { tokens } from './internal/styles'
import './confirm'

/** One campaign the sign can be pressed for. */
export interface StopSignGame {
  readonly id: string
  readonly name: string
}

/** `st-stop`: pressed and confirmed, for this campaign (`null` when the sign was given no `games`). */
export type StStopEvent = CustomEvent<{ readonly id: string | null }>

const OCTAGON = html`<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">
    <path
      d="M12.7 2.5h14.6l10.2 10.2v14.6L27.3 37.5H12.7L2.5 27.3V12.7z"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
    ></path>
    <text
      x="20"
      y="24"
      text-anchor="middle"
      font-family="system-ui, sans-serif"
      font-size="11"
      font-weight="800"
      fill="currentColor"
    >
      STOP
    </text>
  </svg>`

const CARD = html`<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">
  <rect x="8.5" y="3.5" width="23" height="33" rx="3" fill="none" stroke="currentColor" stroke-width="2"></rect>
  <path d="M14 13l12 14M26 13L14 27" stroke="currentColor" stroke-width="4" stroke-linecap="round"></path>
</svg>`

export class StStopSign extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    stopColours,
    css`
      :host {
        position: fixed;
        inset-inline-start: max(1rem, env(safe-area-inset-left));
        inset-block-end: calc(
          max(1rem, env(safe-area-inset-bottom)) + var(--st-stop-sign-lift, 0px)
        );
        z-index: var(--st-stop-sign-z, 30);
        display: block;
      }
      button {
        display: grid;
        place-items: center;
        inline-size: 3.5rem;
        block-size: 3.5rem;
        padding: 0;
        border: 2px solid var(--_stop-ink);
        border-radius: 50%;
        background: var(--_stop);
        color: var(--_stop-ink);
        box-shadow: 0 4px 14px rgb(0 0 0 / 0.4);
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }
      button:hover {
        background: var(--_stop-hover);
      }
      button:focus-visible {
        outline: 3px solid var(--_focus);
        outline-offset: 3px;
      }
      button[aria-disabled='true'] {
        cursor: default;
      }
      svg {
        inline-size: 2.5rem;
        block-size: 2.5rem;
      }
      fieldset {
        display: grid;
        gap: var(--_space-1);
        margin: var(--_space-3) 0 0;
        padding: 0;
        border: 0;
      }
      legend {
        padding: 0;
        font-weight: 700;
      }
      label {
        display: flex;
        align-items: center;
        gap: var(--_space-2);
        min-block-size: var(--_tap);
      }
      p {
        margin: 0;
      }
      .credit {
        margin-block-start: var(--_space-3);
        color: var(--_ink-muted);
        font-size: var(--_text-sm);
      }
      .credit a {
        color: inherit;
      }
      slot[name='tools'] {
        display: none;
      }
      @media screen and (width < 60rem) and (height >= 30rem) {
        :host([strip]) {
          inset-inline: 0;
          inset-block-end: 0;
          box-sizing: border-box;
          display: flex;
          align-items: center;
          block-size: calc(var(--st-stop-strip, 3.5rem) + env(safe-area-inset-bottom));
          padding-block-end: env(safe-area-inset-bottom);
          padding-inline: max(1rem, env(safe-area-inset-left))
            max(1rem, env(safe-area-inset-right));
          border-block-start: 1px solid var(--st-stop-strip-line, var(--_line));
          background: var(--st-stop-strip-ground, var(--_raised));
        }
        :host([strip]) button {
          inline-size: 2.75rem;
          block-size: 2.75rem;
          box-shadow: none;
        }
        :host([strip]) slot[name='tools'] {
          display: flex;
          align-items: center;
          gap: var(--_space-2);
          margin-inline-start: auto;
        }
        :host([strip]) svg {
          inline-size: 2rem;
          block-size: 2rem;
        }
      }
      @media print {
        :host {
          display: none;
        }
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    game: { type: String },
    xCard: { type: Boolean, attribute: 'x-card' },
    games: { attribute: false },
    strip: { type: Boolean, reflect: true },
    runs: { type: Boolean },
    runner: { type: String },
    unavailable: { type: String },
    busy: { type: Boolean },
    asking: { state: true },
    picked: { state: true }
  }

  /** The campaign's name, said in the question. */
  declare game: string | undefined
  /** The site calls it the X Card, and draws a card with an X. */
  declare xCard: boolean
  /** For a page about somebody in more than one campaign: which to stop is part of the question. */
  declare games: readonly StopSignGame[] | undefined
  /** On a phone or tablet it stands in a strip of its own along the window's foot. */
  declare strip: boolean
  /** Whoever is looking runs the campaign themselves: there is no GM to be told. */
  declare runs: boolean
  /** What the game calls whoever runs it. Defaults to "GM". */
  declare runner: string
  /** Why a press can't reach the campaign now, and what to do instead. The button stays and says this. */
  declare unavailable: string | undefined
  /** A press is on its way. */
  declare busy: boolean
  /** The question is open. */
  declare asking: boolean
  declare picked: string | undefined

  constructor() {
    super()
    this.xCard = false
    this.strip = false
    this.runs = false
    this.runner = 'GM'
    this.busy = false
    this.asking = false
  }

  /** Opens the question, as a press of the button does. */
  ask(): void {
    if (!this.busy) this.asking = true
  }

  override willUpdate(changed: PropertyValues): void {
    if (!changed.has('games')) return
    if (this.games?.some(({ id }) => id === this.picked)) return
    // The one picked is gone: asked again, never a press for another in its place.
    if (this.picked !== undefined) this.asking = false
    this.picked = this.games?.[0]?.id
  }

  #press(): void {
    this.asking = false
    if (this.unavailable) return
    emit(this, 'st-stop', { id: this.picked ?? null })
  }

  protected override render(): TemplateResult {
    const games = this.games ?? []
    const named = games.length === 1 ? games[0]?.name : games.length === 0 ? this.game : undefined
    const told = this.runs
      ? 'Nobody is told it was you.'
      : `Nobody is told it was you, except your ${this.runner}.`
    const name = this.xCard ? 'X Card' : 'Stop sign'
    const the = this.xCard ? 'X Card' : 'stop sign'
    return html`<button
        part="button"
        type="button"
        aria-haspopup="dialog"
        aria-label=${name}
        title=${name}
        aria-disabled=${this.busy ? 'true' : nothing}
        @click=${() => this.ask()}
      >
        ${this.xCard ? CARD : OCTAGON}
      </button>
      <slot name="tools"></slot>
      <st-confirm
        .open=${this.asking}
        heading=${this.unavailable ? `The ${the} can’t be sent` : `Press the ${the}?`}
        confirm-label=${this.unavailable ? 'OK' : 'Yes, stop the game'}
        cancel-label="Not now"
        .danger=${!this.unavailable}
        @st-confirm=${(event: Event) => {
          event.stopPropagation()
          this.#press()
        }}
        @st-cancel=${(event: Event) => {
          event.stopPropagation()
          this.asking = false
        }}
      >
        ${
          this.unavailable
            ? html`<p>${this.unavailable}</p>`
            : html`<p>
                This pauses ${named || 'the game'} for everyone in it, here and in its Discord
                channel if it has one. ${told} You don’t have to say why.
              </p>`
        }
        ${
          games.length > 1 && !this.unavailable
            ? html`<fieldset>
                <legend>Which campaign?</legend>
                ${games.map(
                  ({ id, name }) => html`<label
                    ><input
                      type="radio"
                      name="game"
                      .checked=${id === this.picked}
                      @change=${() => {
                        this.picked = id
                      }}
                    />${name}</label
                  >`
                )}
              </fieldset>`
            : nothing
        }
        <p class="credit">
          Based on the
          <a href="https://tinyurl.com/x-card-rpg" target="_blank" rel="noopener">X-Card</a> by John
          Stavropoulos.
        </p>
      </st-confirm>`
  }
}

define('st-stop-sign', StStopSign)
