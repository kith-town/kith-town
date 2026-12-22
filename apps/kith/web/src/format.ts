import type { GameSummary } from './api.ts'
/**
 * Times on the site are the reader's local clock, and every date is written the
 * way their own language writes one. A day the server grouped sessions by is
 * the circle's (`dayHeading`), whatever zone the reader is in.
 */
const dayShort = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short'
})
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const clockUtc = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC'
})
const weekdayLong = new Intl.DateTimeFormat(undefined, { weekday: 'long' })
const dayLong = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC'
})

export function stamp(unix: number): string {
  const d = new Date(unix * 1000)
  return `${dayShort.format(d)} at ${clock.format(d)}`
}

const sameDay = (a: Date, b: Date): boolean => a.toDateString() === b.toDateString()

/** When a session starts, as somebody would say it: "Today, 7:00 PM", "Tomorrow, 7:00 PM", then "Fri, Dec 25, 7:00 PM". */
export function dayAndTime(unix: number, now = Date.now()): string {
  const at = new Date(unix * 1000)
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const day = sameDay(at, new Date(now))
    ? 'Today'
    : sameDay(at, tomorrow)
      ? 'Tomorrow'
      : dayShort.format(at)
  return `${day}, ${clock.format(at)}`
}

/** Which of its campaign's sessions a title names: "Session 4" of "The Ember Court — Session 4". */
export function sessionOf(title: string, campaign: string): string | null {
  const start = `${campaign} — `
  return title.startsWith(start) ? title.slice(start.length) : null
}

/** A day's heading from its `YYYY-MM-DD`, which is already the circle's own day: "Tuesday, December 22". */
export function dayHeading(day: string): string {
  return dayLong.format(new Date(`${day}T00:00:00Z`))
}

/** An hour of the day, 0 to 23, as the reader's clock writes it: "9:00 AM", or "09:00". */
export function hourLabel(hour: number): string {
  return clockUtc.format(new Date(Date.UTC(2000, 0, 1, hour)))
}

const dayMonthYear = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric'
})

/** A day in history, with its year: "Mon, 5 Oct 2026". */
export function onDay(unix: number): string {
  return dayMonthYear.format(new Date(unix * 1000))
}

export function time(unix: number): string {
  return clock.format(new Date(unix * 1000))
}

const dayMonthOnly = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })

/** How long ago something started waiting: "just now", "12 min ago", "3 h ago", then the day. */
export function ago(unix: number, now = Date.now()): string {
  const minutes = Math.floor((now - unix * 1000) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  if (hours < 48) return '1 day ago'
  return dayMonthOnly.format(new Date(unix * 1000))
}

/** The reader's own date as YYYY-MM-DD, as `<st-month>` names its days. */
export function isoDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function asOf(unix: number): string {
  return `as of ${time(unix)}`
}

export function inDays(unix: number, now = Date.now()): string {
  const days = Math.round((unix * 1000 - now) / 86_400_000)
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

export function cadence(listing: {
  when: { startsAt: number | null; endsAt: number | null; intervalWeeks: number | null }
}): string[] {
  const { startsAt, endsAt, intervalWeeks } = listing.when
  const chips: string[] = []
  if (intervalWeeks && startsAt) {
    const day = weekdayLong.format(new Date(startsAt * 1000))
    chips.push(
      intervalWeeks === 1
        ? `Every ${day}`
        : intervalWeeks === 2
          ? `Every other ${day}`
          : `Every ${intervalWeeks} weeks on ${day}`
    )
    chips.push(time(startsAt))
  } else if (startsAt) {
    chips.push(stamp(startsAt))
    if (endsAt) chips.push(`to ${time(endsAt)}`)
  }
  return chips
}

/** Who runs it, worded as a game's own page words it. */
export function leadLine(game: Pick<GameSummary, 'kind' | 'lead'>): string {
  if (!game.lead) return ''
  return `Campaign run by ${game.lead.name}`
}

/** Who runs it: the campaign's GM. */
export function leadChip(game: Pick<GameSummary, 'kind' | 'lead'>): string | null {
  if (!game.lead) return null
  return `GM: ${game.lead.name}`
}

/** A span of seconds the way somebody would say it: minutes, hours, or days. */
export function span(seconds: number): string {
  const h = seconds / 3600
  if (h < 1) return `${Math.round(seconds / 60)} minutes`
  if (h < 48) return `${Math.round(h)} hours`
  return `${Math.round(h / 24)} days`
}
