import { isServer } from 'lit'

/** The zone, when this browser or server knows it: a date in its own beats no card. */
function known(timeZone: string | undefined): string | undefined {
  try {
    if (timeZone) new Intl.DateTimeFormat(undefined, { timeZone })
    return timeZone || undefined
  } catch {
    return undefined
  }
}

/** "Thu, Dec 18", in the reader's own language, and in `timeZone` or else their browser's. */
export function day(seconds: number, timeZone?: string): string {
  const zone = known(timeZone)
  return new Date(seconds * 1000).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(zone ? { timeZone: zone } : {})
  })
}

/**
 * Rendering with no page to read a zone from: on a server (Lit's own flag is
 * set only under the `node` condition, so a Worker is caught by the missing
 * `document`).
 */
function serverSide(): boolean {
  return isServer || typeof document === 'undefined'
}

/** The date for a member's session; with no `timeZone`, UTC on a server, like `time`. */
export function sessionDay(seconds: number, timeZone?: string): string {
  return day(seconds, known(timeZone) ?? (serverSide() ? 'UTC' : undefined))
}

/**
 * "7:00 PM", in the reader's own language, and in `timeZone` or else their
 * browser's. Rendered on a server with neither, it is UTC and says so, until
 * the element upgrades.
 */
export function time(seconds: number, timeZone?: string): string {
  const chosen = known(timeZone)
  const unsaid = !chosen && serverSide()
  const zone = unsaid ? 'UTC' : chosen
  const at = new Date(seconds * 1000).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    ...(zone ? { timeZone: zone } : {})
  })
  return unsaid ? `${at} UTC` : at
}

/** "Thu, Dec 18 · 7:00 PM". */
export function when(seconds: number, timeZone?: string): string {
  return `${sessionDay(seconds, timeZone)} · ${time(seconds, timeZone)}`
}
