/**
 * When something is on: its day, its start and its closing time, each its own
 * picker, in the reader's own clock. A closing time at or before the start is
 * the next day's, which is how an evening past midnight is written.
 */
export interface Hours {
  /** YYYY-MM-DD, or empty. */
  day: string
  /** HH:MM, or empty. */
  starts: string
  ends: string
}

export const NO_HOURS: Hours = { day: '', starts: '', ends: '' }

const DAY_MINUTES = 24 * 60
const pad = (n: number) => String(n).padStart(2, '0')
const clockOf = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
const minutesOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5))
const later = (clock: string, minutes: number) => {
  const at = (minutesOf(clock) + minutes) % DAY_MINUTES
  return `${pad(Math.floor(at / 60))}:${pad(at % 60)}`
}

/** How long it runs by the clock on the wall, whatever the clocks do that night. A session's usual length, not one night's. */
export function lengthOf({ starts, ends }: Hours): number {
  return (minutesOf(ends) - minutesOf(starts) + DAY_MINUTES) % DAY_MINUTES || DAY_MINUTES
}

/** The fields for something that starts then and usually runs that long. */
export function hoursAt(startsAt: number, minutes: number): Hours {
  const start = new Date(startsAt * 1000)
  const starts = clockOf(start)
  return {
    day: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
    starts,
    ends: later(starts, minutes)
  }
}

const overnight = ({ starts, ends }: Hours) =>
  starts !== '' && ends !== '' && minutesOf(ends) <= minutesOf(starts)

/** Both times in unix seconds, or null until all three are picked. */
export function spanOf(hours: Hours): { startsAt: number; endsAt: number } | null {
  const { day, starts, ends } = hours
  if (!day || !starts || !ends) return null
  const start = new Date(`${day}T${starts}`)
  const end = new Date(`${day}T${ends}`)
  if (overnight(hours)) end.setDate(end.getDate() + 1)
  const [startsAt, endsAt] = [start, end].map(at => Math.floor(at.getTime() / 1000))
  return startsAt && endsAt ? { startsAt, endsAt } : null
}

/** A new start keeps the length: the closing time moves with it, or is the usual one the first time. */
function startingAt(hours: Hours, starts: string, usualMinutes: number): Hours {
  if (!starts) return { ...hours, starts }
  if (!hours.ends) return { ...hours, starts, ends: later(starts, usualMinutes) }
  if (!hours.starts) return { ...hours, starts }
  return { ...hours, starts, ends: later(starts, lengthOf(hours)) }
}

/** Three fields for a `.row`; `id` starts each one's id. */
export function HoursFields({
  id,
  value,
  usualMinutes,
  onChange,
  dayLabel = 'Day',
  required = true
}: {
  id: string
  value: Hours
  usualMinutes: number
  onChange: (hours: Hours) => void
  dayLabel?: string
  required?: boolean
}) {
  const { day, starts, ends } = value
  const hours = { day, starts, ends }
  return (
    <>
      <div className="field" style={{ flex: '0 1 180px' }}>
        <label htmlFor={`${id}-day`}>{dayLabel}</label>
        <input
          id={`${id}-day`}
          type="date"
          value={day}
          required={required}
          onChange={e => onChange({ ...hours, day: e.target.value })}
        />
      </div>
      <div className="field" style={{ flex: '0 1 150px' }}>
        <label htmlFor={`${id}-starts`}>Starts, your time</label>
        <input
          id={`${id}-starts`}
          type="time"
          value={starts}
          required={required}
          onChange={e => onChange(startingAt(hours, e.target.value, usualMinutes))}
        />
      </div>
      <div className="field" style={{ flex: '0 1 150px' }}>
        <label htmlFor={`${id}-ends`}>{overnight(hours) ? 'Ends, next day' : 'Ends'}</label>
        <input
          id={`${id}-ends`}
          type="time"
          value={ends}
          required={required}
          onChange={e => onChange({ ...hours, ends: e.target.value })}
        />
      </div>
    </>
  )
}
