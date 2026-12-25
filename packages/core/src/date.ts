/**
 * A calendar day in words, `22 December 2026` from `2026-12-22`: the one style
 * every site writes on a page that is the same for everyone (What's new, a
 * policy's date). It reads the same in every country, unlike 12/22/2026.
 */
export function longDay(day: string): string {
  return inWords(day, 'en-GB')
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

/** How a session's date is written: in `timeZone` (default the reader's), in `locale` (default theirs). */
export interface SessionDateOptions {
  readonly timeZone?: string
  readonly locale?: string
  /** The words for a day near enough to name; without them its date is written. */
  readonly today?: string
  readonly tomorrow?: string
  /** Now, for a test. */
  readonly now?: Date
}

const zoned = (options: SessionDateOptions): { timeZone?: string } =>
  options.timeZone === undefined ? {} : { timeZone: options.timeZone }

/** A session's day: "Fri, Dec 25". `at` is in seconds, as Kith.town sends it. */
export function sessionDay(at: number, options: SessionDateOptions = {}): string {
  return new Date(at * 1000).toLocaleDateString(options.locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...zoned(options)
  })
}

/** A session's hour: "7:00 PM". */
export function sessionHour(at: number, options: SessionDateOptions = {}): string {
  return new Date(at * 1000).toLocaleTimeString(options.locale, {
    hour: 'numeric',
    minute: '2-digit',
    ...zoned(options)
  })
}

/**
 * When a session is: "Fri, Dec 25, 7:00 PM", or "Tomorrow, 7:00 PM" where
 * `tomorrow` gives the word. A comma, never "at" or a dot; say the time zone
 * once a page, not in every date.
 */
export function sessionWhen(at: number, options: SessionDateOptions = {}): string {
  const now = options.now ?? new Date()
  // The calendar day in the reader's zone, as a number of days.
  const dayOf = (date: Date): number =>
    Date.parse(date.toLocaleDateString('en-CA', zoned(options))) / 86_400_000
  const away = dayOf(new Date(at * 1000)) - dayOf(now)
  const near = away === 0 ? options.today : away === 1 ? options.tomorrow : undefined
  return `${near ?? sessionDay(at, options)}, ${sessionHour(at, options)}`
}
