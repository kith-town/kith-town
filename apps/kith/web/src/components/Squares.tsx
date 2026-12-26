type Tally = { in: number; out: number; maybe: number; noReply: number }

/** "3 coming, 1 maybe, 1 can’t", with whoever has yet to answer. Nothing for a session with nobody on it. */
export const countWords = (tally: Tally): string =>
  [
    tally.in || (!tally.noReply && (tally.maybe || tally.out)) ? `${tally.in} coming` : null,
    tally.maybe ? `${tally.maybe} maybe` : null,
    tally.out ? `${tally.out} can’t` : null,
    tally.noReply ? `${tally.noReply} to answer` : null
  ]
    .filter(Boolean)
    .join(', ')

/** The attendance squares from the Discord posts, in the site's palette. The words with them say how many. */
export function TallySquares({ tally }: { tally: Tally }) {
  const cells = [
    ...Array<string>(tally.in).fill('in'),
    ...Array<string>(tally.maybe).fill('maybe'),
    ...Array<string>(tally.out).fill('out'),
    ...Array<string>(tally.noReply).fill('')
  ].slice(0, 24)
  return (
    <span className="squares" aria-hidden="true">
      {cells.map((kind, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed cells that never move; the seat number is the key
        <span key={i} className={kind} />
      ))}
    </span>
  )
}

/** Seats drawn as squares up to this many; a bigger campaign says the count alone. */
const MOST_SEATS = 12

/** A campaign's seats, the taken ones filled. The words beside them say how many. */
export function SeatSquares({ taken, capacity }: { taken: number; capacity: number }) {
  if (capacity > MOST_SEATS) return null
  return (
    <span className="squares" aria-hidden="true">
      {Array.from({ length: capacity }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed cells that never move; the seat number is the key
        <span key={i} className={i < taken ? 'in' : undefined} />
      ))}
    </span>
  )
}
