// <st-hand-over>: how a campaign's GM hands it to one of its players, the same on every game site.
//
//   <st-hand-over open campaign="The Salt Road"
//     .players=${[{ accountId: 'a1', name: 'Mira' }]}
//     goes="The campaign, its party and its invite."
//     stays="Your notes and encounters."></st-hand-over>
//
// Pressing its button fires `st-hand-over` with who was picked (`detail.accountId`, `detail.name`)
// and leaves it open: the site hands the campaign over (`busy` meanwhile, `error` if it could
// not) and closes it. Cancel, Escape and × close it and fire `st-cancel`, except while `busy`.
// `gm` is what the game calls a GM ("Mediator").
//
// Parts, for the site's own look: dialog, header, heading, body, actions,
// lead, player, goes, stays, error, cancel, confirm.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, emit } from '../internal/element'
import { tokens } from '../internal/styles'
import '../button'
import type { StDialog } from '../dialog'
import '../dialog'
import type { StSelect } from '../select'
import '../select'

/** A player who could run the campaign, by their account on the site. */
export interface HandOverPlayer {
  readonly accountId: string
  readonly name: string
}

export class StHandOver extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: contents;
      }
      .all {
        display: grid;
        gap: var(--_space-4);
      }
      p {
        margin: 0;
      }
      .lines {
        display: grid;
        gap: var(--_space-1);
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
    open: { type: Boolean, reflect: true },
    campaign: { type: String },
    gm: { type: String },
    players: { type: Array },
    goes: { type: String },
    stays: { type: String },
    picked: { state: true },
    busy: { type: Boolean },
    error: { type: String }
  }

  declare open: boolean
  /** The campaign's name. */
  declare campaign: string
  /** What the game calls whoever runs a campaign. */
  declare gm: string
  /** Who could take it: its players, but not its GM. */
  declare players: readonly HandOverPlayer[]
  /** What the new GM gets, a whole sentence. */
  declare goes: string
  /** What stays with the old one, a whole sentence. */
  declare stays: string
  declare picked: string
  /** It is being handed over. */
  declare busy: boolean
  /** Why it could not be, for its GM. */
  declare error: string | undefined

  constructor() {
    super()
    this.open = false
    this.campaign = ''
    this.gm = 'GM'
    this.players = []
    this.goes = ''
    this.stays = ''
    this.picked = ''
    this.busy = false
  }

  /** Whoever is picked, or the first while nobody is; one who left meanwhile is nobody. */
  get #player(): HandOverPlayer | undefined {
    const players = this.players ?? []
    return this.picked === ''
      ? players[0]
      : players.find(({ accountId }) => accountId === this.picked)
  }

  #cancel(): void {
    if (!this.open || this.busy) return
    this.open = false
    emit(this, 'st-cancel', null)
  }

  #confirm(press: MouseEvent): void {
    // The second press of a double press on what opened it may land here: not an answer.
    if (!this.open || this.busy || press.detail > 1) return
    const player = this.#player
    if (player !== undefined) emit<HandOverPlayer>(this, 'st-hand-over', { ...player })
  }

  // Opened afresh, last time's pick is forgotten. Somebody who left is not swapped for another
  // under the GM's hand: they pick again.
  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('open') && this.open) this.picked = this.players?.[0]?.accountId ?? ''
  }

  // The inner dialog closes itself, which the binding doesn't see: open it again if this one is
  // still open.
  protected override updated(): void {
    const dialog = this.renderRoot.querySelector<StDialog>('st-dialog')
    if (dialog !== null) dialog.open = this.open
  }

  protected override render(): TemplateResult {
    const player = this.#player
    return html`<st-dialog
      .open=${this.open}
      heading="Hand over the campaign"
      exportparts="dialog, header, heading, body, actions"
      @st-close=${(event: Event) => {
        event.stopPropagation()
        this.#cancel()
        this.requestUpdate()
      }}
    >
      <div class="all">
        <p part="lead">Pick who runs ${this.campaign || 'this campaign'} from now on. You stay in it as a player.</p>
        ${this.#picker(player)}
        ${
          this.goes || this.stays
            ? html`<div class="lines">
                ${this.goes ? html`<p part="goes"><strong>They get:</strong> ${this.goes}</p>` : nothing}
                ${this.stays ? html`<p part="stays"><strong>You keep:</strong> ${this.stays}</p>` : nothing}
              </div>`
            : nothing
        }
        <p class="error" part="error" role="alert">${this.error || nothing}</p>
      </div>
      <st-button slot="actions" part="cancel" ?disabled=${this.busy} @click=${() => this.#cancel()}>Cancel</st-button>
      <st-button
        slot="actions"
        part="confirm"
        variant="primary"
        ?busy=${this.busy}
        ?disabled=${player === undefined}
        @click=${(event: MouseEvent) => this.#confirm(event)}
        >Hand it over</st-button
      >
    </st-dialog>`
  }

  #picker(player: HandOverPlayer | undefined): TemplateResult {
    const players = this.players ?? []
    if (players.length === 0)
      return html`<p part="player">Nobody else is in it yet. Invite a player first.</p>`
    return html`<st-select
      part="player"
      label=${`New ${this.gm}`}
      .options=${[
        ...(player === undefined
          ? [{ value: this.picked, label: 'Pick a player', disabled: true }]
          : []),
        ...players.map(({ accountId, name }) => ({ value: accountId, label: name }))
      ]}
      .value=${player?.accountId ?? this.picked}
      ?disabled=${this.busy}
      @change=${(event: Event) => {
        this.picked = (event.currentTarget as StSelect).value
      }}
    ></st-select>`
  }
}

define('st-hand-over', StHandOver)
