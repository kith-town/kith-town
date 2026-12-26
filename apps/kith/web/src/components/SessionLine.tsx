import type { ReactNode } from 'react'
import { comingDay, dayInMonth, inDays, time } from '../format.ts'
import { SessionNote } from './SessionNote.tsx'

/**
 * How a session looks in any list of them: its day and hour, what it is, how it stands where that
 * isn't the usual, and what can be done about it. Every part has its place whether or not it has
 * anything to say, so a press moves nothing (`.session-row` in styles.css).
 */
export function SessionLine({
  startsAt,
  title,
  under = [],
  note,
  status,
  out,
  action,
  off = false,
  monthly = false,
  near = false,
  children
}: {
  startsAt: number
  title: ReactNode
  /** The smaller words under its title. */
  under?: (ReactNode | null)[]
  /** Its GM's word to the party. */
  note?: string | null | undefined
  status?: ReactNode
  /** How many are coming, and who can't make it: the one thing on it in red. */
  out?: ReactNode
  action?: ReactNode
  /** Called off: still on the list, and quieter. */
  off?: boolean
  /** Under its month's heading, so its day needs no month. */
  monthly?: boolean
  /** The next one there is: says how far off. */
  near?: boolean
  children?: ReactNode
}) {
  const parts = under.filter(Boolean)
  const days = near ? inDays(startsAt) : null
  return (
    <article className={`panel-row session-row${off ? ' off' : ''}`}>
      <p className="session-day num">
        <strong>{monthly ? dayInMonth(startsAt) : comingDay(startsAt)}</strong>
        <span>{time(startsAt)}</span>
        {days ? <span>{days.charAt(0).toUpperCase() + days.slice(1)}</span> : null}
      </p>
      <div className="session-what">
        {title}
        {parts.length ? (
          <p className="muted">
            {parts.map((part, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed few, in a fixed order
              <span key={i}>
                {i ? ', ' : null}
                {part}
              </span>
            ))}
          </p>
        ) : null}
        {off ? null : <SessionNote note={note} />}
      </div>
      <p className="session-status">{status}</p>
      <p className="session-out">{out}</p>
      {action ? <div className="session-answer">{action}</div> : null}
      {children}
    </article>
  )
}
