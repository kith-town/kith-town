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

/** A time zone as somebody looks for it: "New York, America" from `America/New_York`. */
export function zoneName(zone: string): string {
  return zone.replaceAll('_', ' ').split('/').reverse().join(', ')
}

/**
 * A time zone with how far it stands from GMT: "New York, America (GMT-5)". The
 * offset is the one in force at `at`, so it moves with summer time.
 */
export function zoneLabel(zone: string, at: Date = new Date()): string {
  if (zone === 'UTC') return 'UTC'
  const name = zoneName(zone)
  try {
    const offset = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortOffset' })
      .formatToParts(at)
      .find(part => part.type === 'timeZoneName')?.value
    return offset ? `${name} (${offset})` : name
  } catch {
    // A zone this browser doesn't know, or one that can't write an offset.
    return name
  }
}
