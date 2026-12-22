/**
 * A calendar day in words, `22 December 2026` from `2026-12-22`: the one style
 * every site writes on a page that is the same for everyone (What's new, a
 * policy's date). It reads the same in every country, unlike 12/22/2026.
 */
export function longDay(day: string): string {
  const at = new Date(`${day}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(at.getTime()))
    throw new TypeError(`Not a YYYY-MM-DD day: "${day}"`)
  return at.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  })
}
