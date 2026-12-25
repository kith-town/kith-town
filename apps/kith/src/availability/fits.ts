import { instantOf, sameTimeDaysLater, wallClockOf } from '../campaigns/recurrence.ts'

/** From one day to another, both of them included: `YYYY-MM-DD`. */
export interface AwayDates {
  from: string
  until: string
}

/** When somebody can play, as they said it. */
export interface Availability {
  /** The days of the week they can usually play, 0 for Sunday. Empty is not said. */
  days: readonly number[]
  away: readonly AwayDates[]
  /** The zone those are days in. */
  timezone: string
}

/** How many times away somebody can have ahead of them. */
export const MAX_AWAY = 30

/** Something that starts before this hour belongs to the evening before. */
const NIGHT_ENDS = 4

const written = (date: Date) => date.toISOString().slice(0, 10)

/** The day somebody would call it, in their own zone: one at 1 AM on Saturday is Friday night. */
export function eveningOf(startsAt: number, timezone: string): { day: string; weekday: number } {
  const { year, month, day, hour } = wallClockOf(startsAt, timezone)
  const date = new Date(Date.UTC(year, month - 1, hour < NIGHT_ENDS ? day - 1 : day))
  return { day: written(date), weekday: date.getUTCDay() }
}

/** What is in the way of somebody playing then: they are away, it isn't one of their days, or nothing they said. */
export function clashOf(who: Availability, startsAt: number): 'away' | 'unusual' | null {
  const { day, weekday } = eveningOf(startsAt, who.timezone)
  if (who.away.some(({ from, until }) => from <= day && day <= until)) return 'away'
  return who.days.length > 0 && !who.days.includes(weekday) ? 'unusual' : null
}

/** The away dates that aren't over yet. */
export const stillAhead = (away: readonly AwayDates[], timezone: string, now: number) => {
  const today = eveningOf(now, timezone).day
  return away.filter(({ until }) => until >= today)
}

/** How far ahead days are looked for, and how many are offered. */
const LOOK_DAYS = 28
const OFFERED = 5

/**
 * The days that suit the most of them, soonest first among equals and in order: starting tomorrow,
 * at that time of day by the picker's own clock. None that suits nobody.
 */
export function daysThatSuit(
  party: readonly Availability[],
  { clock, timezone, now }: { clock: string; timezone: string; now: number }
): { startsAt: number; clashes: number }[] {
  const [hour = 0, minute = 0] = clock.split(':').map(Number)
  const today = instantOf({ ...wallClockOf(now, timezone), hour, minute, second: 0 }, timezone)
  return Array.from({ length: LOOK_DAYS }, (_, i) => {
    const startsAt = sameTimeDaysLater(today, i + 1, timezone)
    return { startsAt, clashes: party.filter(who => clashOf(who, startsAt) !== null).length }
  })
    .filter(({ clashes }) => clashes < party.length)
    .sort((a, b) => a.clashes - b.clashes || a.startsAt - b.startsAt)
    .slice(0, OFFERED)
    .sort((a, b) => a.startsAt - b.startsAt)
}
