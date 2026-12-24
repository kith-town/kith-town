/** The attendance squares from the Discord posts, in the site's palette. */
export function TallySquares({
  tally
}: {
  tally: { in: number; out: number; maybe: number; noReply: number }
}) {
  const cells = [
    ...Array<string>(tally.in).fill('in'),
    ...Array<string>(tally.maybe).fill('maybe'),
    ...Array<string>(tally.out).fill('out'),
    ...Array<string>(tally.noReply).fill('')
  ].slice(0, 24)
  return (
    <span
      className="squares"
      role="img"
      aria-label={`${tally.in} in, ${tally.maybe} maybe, ${tally.out} out, ${tally.noReply} no reply`}
    >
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
