import { isServer } from 'lit'

/** "Thu, Dec 18", in the reader's own language and time zone. */
export function day(seconds: number): string {
  return new Date(seconds * 1000).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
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

/** The date for a member's session; UTC on a server, like `time`. */
export function sessionDay(seconds: number): string {
  if (!serverSide()) return day(seconds)
  return new Date(seconds * 1000).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  })
}

/**
 * "7:00 PM", in the reader's own language and time zone. Rendered on a server,
 * which knows neither, it is UTC and says so, until the element upgrades.
 */
export function time(seconds: number): string {
  const server = serverSide()
  const at = new Date(seconds * 1000).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    ...(server ? { timeZone: 'UTC' } : {})
  })
  return server ? `${at} UTC` : at
}

/** "Thu, Dec 18 · 7:00 PM". */
export function when(seconds: number): string {
  return `${sessionDay(seconds)} · ${time(seconds)}`
}
