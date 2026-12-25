import type { ReactNode } from 'react'
import { throughHandOff } from '../../../src/hand-off-sites.ts'
import type { Seat } from '../api.ts'
import { Character } from './Character.tsx'

/** Discord's own default face, for a seat whose person is told only to the party. */
const ANONYMOUS_AVATAR = 'https://cdn.discordapp.com/embed/avatars/0.png'

/** The roster as a table: Discord faces, each character over who plays them, the GM lit, and for its GM what each has `said`. */
export function RosterRows({
  seats,
  empty,
  said
}: {
  seats: Seat[]
  empty: string
  /** What somebody said of the next session, by their id. Only its GM is told who can't make it. */
  said?: ReadonlyMap<string, ReactNode> | undefined
}) {
  if (seats.length === 0) return <p className="panel-body muted">{empty}</p>
  const table = (
    <table className="roster">
      <thead className="visually-hidden">
        <tr>
          <th>Avatar</th>
          <th>Character and player</th>
          {said ? <th>Next session</th> : null}
        </tr>
      </thead>
      <tbody>
        {seats.map((seat, i) => (
          <tr
            key={`${seat.role}-${seat.person?.id ?? i}`}
            className={seat.role === 'gm' ? 'gm' : undefined}
          >
            <td className="roster-face">
              <img
                className="discord-avatar"
                src={seat.person?.avatarUrl ?? ANONYMOUS_AVATAR}
                alt=""
                width="28"
                height="28"
                // A blocked CDN leaves the round placeholder, not a broken-image glyph.
                onError={e => {
                  e.currentTarget.style.visibility = 'hidden'
                }}
              />
            </td>
            <td className="roster-who">
              <strong>
                {seat.role === 'gm' ? (
                  (seat.person?.name ?? 'A GM')
                ) : seat.character && seat.sheetUrl ? (
                  <a
                    // Through the hand-off only your own: it would make you an account there.
                    href={seat.mine ? throughHandOff(seat.sheetUrl) : seat.sheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {seat.character}
                  </a>
                ) : (
                  <Character name={seat.character} away={seat.characterAway} />
                )}
              </strong>
              {seat.role === 'gm' ? (
                <small className="gm-word">GM</small>
              ) : (
                <small className="muted">
                  {seat.person?.name ?? 'A player'}
                  {seat.state === 'waitlisted' ? ' (waitlist)' : null}
                </small>
              )}
            </td>
            {said ? (
              <td className="roster-said">{seat.person ? said.get(seat.person.id) : null}</td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  )
  return seats.every(seat => seat.person) ? (
    table
  ) : (
    <>
      {table}
      <p className="panel-body muted">Only the party sees who plays.</p>
    </>
  )
}
