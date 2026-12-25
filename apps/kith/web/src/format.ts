import { wallClockOf } from '../../src/campaigns/recurrence.ts'
import type { GameSummary } from './api.ts'
import { shownZone } from './zone.ts'

/**
 * Times on the site are the reader's local clock, or the zone they chose on
 * Account, and every date is written the way their own language writes one.
 */
function inZone(options: Intl.DateTimeFormatOptions) {
  const made = new Map<string, Intl.DateTimeFormat>()
  return {
    format(date: Date, timeZone = shownZone()): string {
      const format =
        made.get(timeZone) ?? new Intl.DateTimeFormat(undefined, { ...options, timeZone })
      made.set(timeZone, format)
      return format.format(date)
    }
  }
}
const dayShort = inZone({
  weekday: 'short',
  day: 'numeric',
  month: 'short'
})
const clock = inZone({ hour: 'numeric', minute: '2-digit' })
const clockUtc = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC'
})
const weekdayLong = inZone({ weekday: 'long' })
const weekdayShort = inZone({ weekday: 'short' })

/** A day and an hour in a list or a sentence: "Fri, Jan 1, 7:00 PM". */
export function stamp(unix: number): string {
  const d = new Date(unix * 1000)
  return `${dayShort.format(d)}, ${clock.format(d)}`
}

/** A dash with nothing to break the line at after it. */
const RANGE = '–\u2060'

/**
 * All there is to say about when: "Friday, January 1, 7:00–11:00 PM EST". For a session's own page
 * and the dates of a poll, where somebody decides by it.
 */
export function fullWhen(startsAt: number, endsAt?: number): string {
  const zone = { timeZone: shownZone() }
  const start = new Date(startsAt * 1000)
  const thisYear = dayOf(startsAt).slice(0, 4) === isoDay(new Date()).slice(0, 4)
  const day = new Intl.DateTimeFormat(undefined, {
    ...{ weekday: 'long', day: 'numeric', month: 'long', ...zone },
    ...(thisYear ? {} : { year: 'numeric' })
  }).format(start)
  const hours = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', ...zone })
  // A range past midnight would say both days again.
  const until =
    endsAt === undefined
      ? hours.format(start)
      : dayOf(startsAt) === dayOf(endsAt)
        ? hours.formatRange(start, new Date(endsAt * 1000)).replace(/\s*–\s*/, RANGE)
        : `${hours.format(start)}${RANGE}${hours.format(new Date(endsAt * 1000))}`
  return `${day}, ${until} ${zoneShort(startsAt)}`
}

/** When a session starts, as somebody would say it: "Today, 7:00 PM", "Tomorrow, 7:00 PM", then "Fri, Dec 25, 7:00 PM". */
export function dayAndTime(unix: number, now = Date.now()): string {
  const at = new Date(unix * 1000)
  const days = daysUntil(unix, now)
  const day = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : dayShort.format(at)
  return `${day}, ${clock.format(at)}`
}

/** When something happened: "Today, 1:09 AM", "Yesterday, 9:12 PM", then "Mon, Oct 5, 2026, 9:12 PM". */
export function happened(unix: number, now = Date.now()): string {
  const days = daysUntil(unix, now)
  const day = days === 0 ? 'Today' : days === -1 ? 'Yesterday' : onDay(unix)
  return `${day}, ${time(unix)}`
}

/** Which of its campaign's sessions a title names: "Session 4" of "The Ember Court — Session 4". */
export function sessionOf(title: string, campaign: string): string | null {
  const start = `${campaign} — `
  return title.startsWith(start) ? title.slice(start.length) : null
}

/** A session in a sentence: "Session 4 of The Ember Court", or its own title where it has no other. */
export function spoken(title: string, campaign: string | null | undefined): string {
  const session = campaign ? sessionOf(title, campaign) : null
  return session ? `${session} of ${campaign}` : title
}

/** "December", of "2026-12". */
export function monthName(month: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    timeZone: 'UTC'
  }).format(new Date(`${month}-01T12:00:00Z`))
}

/** An hour of the day, 0 to 23, as the reader's clock writes it: "9:00 AM", or "09:00". */
/** Every hour of a day, for a list of them. */
export const HOURS = Array.from({ length: 24 }, (_, hour) => hour)

export function hourLabel(hour: number): string {
  return clockUtc.format(new Date(Date.UTC(2000, 0, 1, hour)))
}

const dayMonthYear = inZone({
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric'
})

/** A day coming up: "Wed, Dec 23". */
export function comingDay(unix: number): string {
  return dayShort.format(new Date(unix * 1000))
}

/** A day under its month's heading: "Wed 23". */
export function dayInMonth(unix: number): string {
  return `${weekdayShort.format(new Date(unix * 1000))} ${Number(dayOf(unix).slice(8))}`
}

/** A day in history: "Fri, Dec 18", with its year only once that isn't this one. */
export function onDay(unix: number, zone?: string): string {
  const thisYear = dayOf(unix).slice(0, 4) === isoDay(new Date()).slice(0, 4)
  return (thisYear ? dayShort : dayMonthYear).format(new Date(unix * 1000), zone)
}

export function time(unix: number, zone?: string): string {
  return clock.format(new Date(unix * 1000), zone)
}

/** The zone a time is shown in, as clocks name it on that day: "EST". */
export function zoneShort(unix: number): string {
  const parts = new Intl.DateTimeFormat(undefined, {
    timeZone: shownZone(),
    timeZoneName: 'short'
  }).formatToParts(new Date(unix * 1000))
  return parts.find(part => part.type === 'timeZoneName')?.value ?? ''
}

/** How long ago something started waiting: "just now", "12 min ago", "3 h ago", then the day, as history has it. */
export function ago(unix: number, now = Date.now()): string {
  const minutes = Math.floor((now - unix * 1000) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  return onDay(unix)
}

/** The day of the week something starts on: "Thursday". */
export function weekday(unix: number, zone?: string): string {
  return weekdayLong.format(new Date(unix * 1000), zone)
}

/** The reader's own date as YYYY-MM-DD, as `<st-month>` names its days. */
export function isoDay(date: Date): string {
  const { year, month, day } = wallClockOf(Math.floor(date.getTime() / 1000), shownZone())
  return [year, month, day].map(n => String(n).padStart(2, '0')).join('-')
}

/** The day something starts on, for its reader: what lists group by. */
export function dayOf(unix: number): string {
  return isoDay(new Date(unix * 1000))
}

/** A plain date as somebody would say it: "Monday, January 4", of "2027-01-04". */
export function plainDay(day: string): string {
  return new Intl.DateTimeFormat(undefined, {
    ...{ weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' },
    ...(day.slice(0, 4) === isoDay(new Date()).slice(0, 4) ? {} : { year: 'numeric' })
  }).format(new Date(`${day}T12:00:00Z`))
}

const dayMedium = inZone({ dateStyle: 'medium' })

/** A plain date: "Dec 22, 2026". */
export function shortDate(unix: number): string {
  return dayMedium.format(new Date(unix * 1000))
}

export function asOf(unix: number): string {
  return `as of ${time(unix)}`
}

/** How many days off that is by the reader's calendar: 0 is today, whatever the hour. */
function daysUntil(unix: number, now: number): number {
  return (Date.parse(dayOf(unix)) - Date.parse(isoDay(new Date(now)))) / 86_400_000
}

export function inDays(unix: number, now = Date.now()): string {
  const days = daysUntil(unix, now)
  if (days <= 0) return 'today'
  if (days === 1) return 'tomorrow'
  return `in ${days} days`
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() ?? '')
    .join('')
}

export function cadence(
  listing: {
    when: { startsAt: number | null; endsAt: number | null; intervalWeeks: number | null }
  },
  zone?: string
): string[] {
  const { startsAt, endsAt, intervalWeeks } = listing.when
  const chips: string[] = []
  if (intervalWeeks && startsAt) {
    const day = weekday(startsAt, zone)
    chips.push(
      intervalWeeks === 1
        ? `Every ${day}`
        : intervalWeeks === 2
          ? `Every other ${day}`
          : `Every ${intervalWeeks} weeks on ${day}`
    )
    chips.push(time(startsAt, zone))
  } else if (startsAt) {
    chips.push(stamp(startsAt))
    if (endsAt) chips.push(`to ${time(endsAt)}`)
  }
  return chips
}

/** Who runs it: the campaign's GM. */
export function leadChip(game: Pick<GameSummary, 'kind' | 'lead'>): string | null {
  if (!game.lead) return null
  return `GM: ${game.lead.name}`
}

const and = new Intl.ListFormat('en', { type: 'conjunction' })

/** Names as somebody would say them: "Cleo", "Cleo and Sam". */
export const listed = (names: string[]): string => and.format(names)
