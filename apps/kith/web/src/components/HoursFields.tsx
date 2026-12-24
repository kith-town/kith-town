import {
  instantOf,
  isGameTime,
  nextEvening,
  wallClockOf
} from '../../../src/campaigns/recurrence.ts'
import type { CampaignPlan } from '../api.ts'
import type { Needs } from '../missing.tsx'
import { knowsZone, shownZone, zoneName } from '../zone.ts'

/**
 * When something is on: its day, its start and its closing time, each its own
 * picker, in the reader's own zone (`shownZone`). A closing time at or before the start is
 * the next day's, which is how an evening past midnight is written.
 */
export interface Hours {
  /** YYYY-MM-DD, or empty. */
  day: string
  /** HH:MM, or empty. */
  starts: string
  ends: string
  /** The zone they were picked in, once any was: the one they are read back in. */
  zone?: string
}

export const NO_HOURS: Hours = { day: '', starts: '', ends: '' }

const DAY_MINUTES = 24 * 60
const pad = (n: number) => String(n).padStart(2, '0')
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
export function hoursAt(startsAt: number, minutes: number, zone = shownZone()): Hours {
  const at = wallClockOf(startsAt, zone)
  const starts = `${pad(at.hour)}:${pad(at.minute)}`
  return {
    day: `${at.year}-${pad(at.month)}-${pad(at.day)}`,
    starts,
    ends: later(starts, minutes),
    zone
  }
}

/**
 * A campaign's regular hours, in the reader's own zone. Where that zone's clocks have
 * moved against the campaign's since the session it counts from, that session
 * would show a start it no longer has here, so they are in the campaign's
 * (or in UTC, in a browser that doesn't know the campaign's).
 */
export function regularHours(p: CampaignPlan): Hours {
  const { anchor, intervalWeeks } = p.cadence
  if (anchor === null || !isGameTime(anchor)) return NO_HOURS
  const own = p.timezone ?? p.circleTimezone
  if (!knowsZone(own)) return hoursAt(anchor, p.usualMinutes, 'UTC')
  const here = hoursAt(anchor, p.usualMinutes)
  const { firstSessionNumber } = p
  const next = nextEvening({ recurrenceAnchor: anchor, intervalWeeks, firstSessionNumber }, own)
  const moved = next && hoursAt(next.startsAt, p.usualMinutes).starts !== here.starts
  return moved ? hoursAt(anchor, p.usualMinutes, own) : here
}

const overnight = ({ starts, ends }: Hours) =>
  starts !== '' && ends !== '' && minutesOf(ends) <= minutesOf(starts)

/** Both times in unix seconds, or null until all three are picked. */
export function spanOf(hours: Hours): { startsAt: number; endsAt: number } | null {
  const { day, starts, ends, zone = shownZone() } = hours
  if (!day || !starts || !ends) return null
  const [year = 0, month = 0, date = 0] = day.split('-').map(Number)
  const at = (clock: string, days: number) => {
    const [hour = 0, minute = 0] = clock.split(':').map(Number)
    return instantOf({ year, month, day: date + days, hour, minute, second: 0 }, zone)
  }
  return { startsAt: at(starts, 0), endsAt: at(ends, overnight(hours) ? 1 : 0) }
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
  startsLabel,
  needs,
  startStays = false
}: {
  id: string
  value: Hours
  usualMinutes: number
  onChange: (hours: Hours) => void
  dayLabel?: string
  /** In place of "Starts, your time". */
  startsLabel?: string
  /** Marks what is missing (`hoursMissing`). */
  needs: Needs
  /** Only its closing time can change. */
  startStays?: boolean
}) {
  const { day, starts, ends, zone = shownZone() } = value
  const hours = { day, starts, ends, zone }
  return (
    <>
      <div className="field" style={{ flex: '0 1 180px' }}>
        <label htmlFor={`${id}-day`}>{dayLabel}</label>
        <input
          id={`${id}-day`}
          type="date"
          value={day}
          {...needs.mark(`${id}-day`)}
          disabled={startStays}
          onChange={e => onChange({ ...hours, day: e.target.value })}
        />
        {needs.say(`${id}-day`)}
      </div>
      <div className="field" style={{ flex: '0 1 150px' }}>
        <label htmlFor={`${id}-starts`}>
          {startsLabel ??
            `Starts, ${zone === shownZone() ? 'your time' : `${zoneName(zone)} time`}`}
        </label>
        <input
          id={`${id}-starts`}
          type="time"
          value={starts}
          {...needs.mark(`${id}-starts`)}
          disabled={startStays}
          onChange={e => onChange(startingAt(hours, e.target.value, usualMinutes))}
        />
        {needs.say(`${id}-starts`)}
      </div>
      <div className="field" style={{ flex: '0 1 150px' }}>
        <label htmlFor={`${id}-ends`}>{overnight(hours) ? 'Ends, next day' : 'Ends'}</label>
        <input
          id={`${id}-ends`}
          type="time"
          value={ends}
          {...needs.mark(`${id}-ends`)}
          onChange={e => onChange({ ...hours, ends: e.target.value })}
        />
        {needs.say(`${id}-ends`)}
      </div>
    </>
  )
}
