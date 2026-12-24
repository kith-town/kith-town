import type { ReactNode } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { hoursMissing, type Missing, type Needs } from '../missing.tsx'
import { HoursFields, type Hours } from './HoursFields.tsx'

/** The most days one poll takes (`MAX_DATES` in src/polls/parse-dates.ts). */
export const MAX_DAYS = 10

export type Day = Hours & { key: number }

/** The next one's key: its fields are named after it. */
export const nextKey = (days: readonly Day[]) => Math.max(-1, ...days.map(day => day.key)) + 1

/** What the rows still need. */
export const daysMissing = (id: string, days: readonly Day[]): Missing =>
  Object.assign({}, ...days.map(d => hoursMissing(`${id}-${d.key}`, d, 'Pick a day to ask about.')))

/** Days that might work, each with its own hours, to change or take off. */
export function DayRows({
  id,
  days,
  usualMinutes,
  few = 0,
  needs,
  note,
  onChange
}: {
  /** Starts each field's id. */
  id: string
  days: readonly Day[]
  usualMinutes: number
  /** How many must stay. */
  few?: number
  /** Marks what is missing (`daysMissing`). */
  needs: Needs
  /** Said under one of them. */
  note?: (day: Day) => ReactNode
  onChange: (change: (days: Day[]) => Day[]) => void
}) {
  return days.map((day, i) => (
    <div key={day.key} className="stack" style={{ gap: 4 }}>
      <fieldset
        className="row"
        style={{ padding: 0, border: 0 }}
        aria-label={days.length > 1 ? `Day ${i + 1}` : 'The day'}
      >
        <HoursFields
          id={`${id}-${day.key}`}
          value={day}
          usualMinutes={usualMinutes}
          needs={needs}
          onChange={hours =>
            onChange(all => all.map(one => (one.key === day.key ? { ...one, ...hours } : one)))
          }
        />
        {days.length > few ? (
          <Button
            type="button"
            label={`Take off day ${i + 1}`}
            onClick={() => onChange(all => all.filter(one => one.key !== day.key))}
          >
            Take off
          </Button>
        ) : null}
      </fieldset>
      {note?.(day)}
    </div>
  ))
}
