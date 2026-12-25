/** Plain dates, YYYY-MM-DD: a day on some campaign's own calendar, with no hour or zone of its own. */

/** "Monday, January 4", of a plain date. */
export function longDay(day: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(`${day}T12:00:00Z`))
}

/** A real date, and not one a browser would turn into the next month's: "2026-02-30" is none. */
export function isDay(day: string): boolean {
  const at = new Date(`${day}T12:00:00Z`)
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === day
}

/** That many days after a plain date. */
export function daysAfter(day: string, days: number): string {
  const at = new Date(`${day}T12:00:00Z`)
  at.setUTCDate(at.getUTCDate() + days)
  return at.toISOString().slice(0, 10)
}
