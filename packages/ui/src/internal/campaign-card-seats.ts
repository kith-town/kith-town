// A campaign card's seats (`../kith/campaign-card`): how many are left, as squares and words.

import { html, nothing } from 'lit'
import type { TemplateResult } from 'lit'

/** Seats drawn as squares up to this many; a bigger table gets the count alone. */
const MOST_SQUARES = 12

/** The card's own words for its seats. */
interface SeatWords {
  readonly fullLabel: string
  readonly seatLabel: string
  readonly seatsLabel: string
}

/** "2 seats open", "1 seat open", or that it is full. */
export function seatWords(players: number, capacity: number, words: SeatWords): string {
  const left = Math.max(0, capacity - players)
  if (left === 0) return words.fullLabel
  return `${left} ${left === 1 ? words.seatLabel : words.seatsLabel}`
}

/** "2 seats open", behind a square for each seat, the taken ones filled. */
export function seatsLeft(players: number, capacity: number, words: SeatWords): TemplateResult {
  const squares =
    capacity <= MOST_SQUARES
      ? html`<span class="seats" part="seats" aria-hidden="true"
          >${Array.from(
            { length: capacity },
            (_, i) => html`<i class=${i < players ? '' : 'empty'}></i>`
          )}</span
        >`
      : nothing
  return html`<span class="open-seats">${squares}${seatWords(players, capacity, words)}</span>`
}
