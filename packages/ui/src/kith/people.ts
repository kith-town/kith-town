// <st-campaign-people>: who runs a campaign and who is in it, for the side of
// its page and for the invite to it. Whoever runs it comes first, then the
// players, each under their character; the `actions` slot under them is for the one
// thing to press, such as Invite or Join.
//
//   <st-campaign-people .people=${[
//     { name: 'Mira', runs: true },
//     { name: 'Tomas', detail: 'Oriel the Lamplighter', href: '/characters/oriel/' }
//   ]}><st-button slot="actions">Invite</st-button></st-campaign-people>
//
// It draws only what it is handed. Parts: group, label, person, empty, actions.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { initials, safeUrl } from '../internal/campaign-card-text'
import { StElement, define } from '../internal/element'
import { tokens } from '../internal/styles'

export interface CampaignPersonShown {
  readonly name: string
  /** Runs the campaign. */
  readonly runs?: boolean | undefined
  readonly avatarUrl?: string | null | undefined
  /**
   * Who a player plays, over their own name: without one, `no-character-label`. For whoever runs
   * it, a line under their name.
   */
  readonly detail?: string | null | undefined
  /** Their character's page: `detail` becomes a link to it. */
  readonly href?: string | null | undefined
}

export class StCampaignPeople extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--_space-4);
        color: var(--_ink);
        font: var(--_text-md) / 1.35 var(--_font-body);
      }
      h2 {
        margin: 0 0 var(--_space-2);
        color: var(--_ink-muted);
        font: 600 var(--_text-sm) / 1.3 var(--_font-body);
      }
      ul {
        display: grid;
        gap: var(--_space-3);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      li {
        display: grid;
        grid-template-columns: 2.25rem minmax(0, 1fr);
        align-items: center;
        gap: var(--_space-3);
        overflow-wrap: break-word;
      }
      .face {
        display: grid;
        place-items: center;
        inline-size: 2.25rem;
        block-size: 2.25rem;
        border-radius: 50%;
        background: var(--_sunken);
        color: var(--_ink-muted);
        font-size: var(--_text-sm);
        font-weight: 600;
        object-fit: cover;
      }
      .first,
      .under {
        display: block;
      }
      .first {
        font-weight: 600;
      }
      .nobody {
        color: var(--_ink-muted);
      }
      .under,
      p {
        color: var(--_ink-muted);
        font-size: var(--_text-sm);
      }
      a {
        color: inherit;
        text-underline-offset: 0.2em;
      }
      p {
        margin: 0;
      }
      slot {
        display: flex;
        flex-wrap: wrap;
        gap: var(--_space-2);
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    people: { type: Array },
    runsLabel: { type: String, attribute: 'runs-label' },
    playersLabel: { type: String, attribute: 'players-label' },
    emptyLabel: { type: String, attribute: 'empty-label' },
    noCharacterLabel: { type: String, attribute: 'no-character-label' }
  }

  /** Everybody in it, in the order to show them. Unset draws no list: it isn't known yet. */
  declare people: readonly CampaignPersonShown[] | undefined
  /** Over whoever runs it. */
  declare runsLabel: string
  /** Over the players. */
  declare playersLabel: string
  /** In place of the players while there are none. Empty leaves their part out. */
  declare emptyLabel: string
  /** Over a player who has nobody to play yet. */
  declare noCharacterLabel: string

  constructor() {
    super()
    this.runsLabel = 'Run by'
    this.playersLabel = 'Players'
    this.emptyLabel = 'Nobody has joined yet.'
    this.noCharacterLabel = 'No character yet'
  }

  protected override render(): TemplateResult {
    const { people } = this
    const runs = people?.filter(person => person.runs) ?? []
    const players = people?.filter(person => !person.runs) ?? []
    return html`${runs.length ? this.#group(this.runsLabel, runs) : nothing}${
      people && (players.length || this.emptyLabel)
        ? this.#group(this.playersLabel, players)
        : nothing
    }<slot name="actions" part="actions"></slot>`
  }

  #group(label: string, people: readonly CampaignPersonShown[]): TemplateResult {
    return html`<section part="group">
      <h2 part="label">${label}</h2>
      ${
        people.length
          ? html`<ul role="list">${people.map(person => this.#person(person))}</ul>`
          : html`<p part="empty">${this.emptyLabel}</p>`
      }
    </section>`
  }

  #person({ name, runs, avatarUrl, detail, href }: CampaignPersonShown): TemplateResult {
    const face = safeUrl(avatarUrl ?? null)
    const link = safeUrl(href ?? null)
    const words = detail && (link ? html`<a href=${link}>${detail}</a>` : detail)
    const first = runs ? name : words || html`<span class="nobody">${this.noCharacterLabel}</span>`
    const under = runs ? words : name
    return html`<li part="person">
      ${
        face
          ? html`<img class="face" src=${face} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`
          : html`<span class="face" aria-hidden="true">${initials(name)}</span>`
      }
      <span
        ><span class="first">${first}</span>${
          under ? html`<span class="under">${under}</span>` : nothing
        }</span
      >
    </li>`
  }
}

define('st-campaign-people', StCampaignPeople)
