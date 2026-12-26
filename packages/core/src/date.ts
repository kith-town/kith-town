/**
 * A calendar day in words, `December 22, 2026` from `2026-12-22`: the one style
 * every site writes on a page that is the same for everyone (What's new, a
 * policy's date), in the American order its spelling has.
 */
export function longDay(day: string): string {
  return inWords(day, 'en-US')
}

function inWords(day: string, locale: string | undefined): string {
  const at = new Date(`${day}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(at.getTime()))
    throw new TypeError(`Not a YYYY-MM-DD day: "${day}"`)
  return at.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  })
}

/**
 * The same day in the reader's own order: `December 22, 2026` in the United States, `22 December
 * 2026` in Britain. For a page drawn in their browser; one built ahead doesn't know who reads it,
 * so it writes `longDay`.
 */
export function readerDay(day: string, locale?: string): string {
  return inWords(day, locale)
}

/** Cities the zone list still keeps under a name they no longer go by. */
const RENAMED: Readonly<Record<string, string>> = {
  Calcutta: 'Kolkata',
  Godthab: 'Nuuk',
  Katmandu: 'Kathmandu',
  Kiev: 'Kyiv',
  Rangoon: 'Yangon',
  Saigon: 'Ho Chi Minh City'
}

/**
 * A time zone as somebody looks for it: "New York" from `America/New_York`. Its
 * state or country follows where the zone names one, as several cities can share
 * a name: "San Juan, Argentina". A city that was renamed has the name it goes by now.
 */
export function zoneName(zone: string): string {
  const parts = zone.replaceAll('_', ' ').split('/')
  const city = parts.at(-1) ?? zone
  const name = RENAMED[city] ?? city
  return parts.length > 2 ? `${name}, ${parts.at(-2)}` : name
}

/**
 * A time zone with how far it stands from GMT: "New York (GMT-5)". The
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

/**
 * The day it is where the person is, as `2026-12-24`: a session in the evening
 * is that evening's, never the next day's by UTC.
 */
export function localDay(now: Date = new Date()): string {
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}
