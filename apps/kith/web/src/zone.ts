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
