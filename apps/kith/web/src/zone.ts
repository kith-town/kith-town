/** The time zone this browser keeps, or undefined when it doesn't know a real one (`Etc/Unknown`). */
export function browserZone(): string | undefined {
  try {
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone
    new Intl.DateTimeFormat('en-GB', { timeZone: zone })
    return zone && zone !== 'Etc/Unknown' ? zone : undefined
  } catch {
    return undefined
  }
}

/** Whether this browser can write a time in that zone: an older one may not know its name. */
export function knowsZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** The zone somebody chose on Account, or none for wherever their browser is. */
let chosen: string | undefined

/** Set by the page's root from who is signed in (`router.tsx`), before anything under it draws a time. */
export function showTimesIn(zone: string | null | undefined): void {
  // One this browser doesn't know: its own is better than no page.
  chosen = zone && knowsZone(zone) ? zone : undefined
}

/** The zone every time on the site is shown and picked in. */
export function shownZone(): string {
  return chosen ?? browserZone() ?? 'UTC'
}

/** A zone as somebody would look for it: "New York, America". */
export function zoneName(zone: string): string {
  return zone.replaceAll('_', ' ').split('/').reverse().join(', ')
}
