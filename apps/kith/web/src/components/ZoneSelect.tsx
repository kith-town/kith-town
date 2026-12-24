import { zoneLabel } from '@kithtown/core'
import { browserZone, zoneName } from '../zone.ts'

const byName = (a: string, b: string) => zoneName(a).localeCompare(zoneName(b))
let zones: string[] | undefined

/** What this browser lists, or an older one's own zone, which is all it can say. */
function knownZones(): string[] {
  const listed = Intl.supportedValuesOf?.('timeZone') ?? [browserZone() ?? 'UTC']
  zones ??= [...new Set([...listed, 'UTC'])].sort(byName)
  return zones
}

const labels = new Map<string, string>()

/** Written once a visit: a formatter for each of 400 zones takes a moment. */
function labelOf(zone: string): string {
  const label = labels.get(zone) ?? zoneLabel(zone)
  labels.set(zone, label)
  return label
}

/** Every time zone the browser knows, its own first and the rest by city, so typing one finds it. `blank` is what choosing none means. */
export function ZoneSelect({
  id,
  value,
  blank,
  disabled = false,
  describedBy,
  onChange
}: {
  id: string
  value: string
  blank: string
  disabled?: boolean
  /** The id of what is said under it. */
  describedBy?: string
  onChange: (zone: string) => void
}) {
  const known = knownZones()
  const own = browserZone()
  // One city can be listed under an older name and kept under its new one: once is enough.
  const twin = value && !known.includes(value) ? zoneName(value) : undefined
  const others = known.filter(
    zone => (zone !== own || zone === value) && (!twin || zoneName(zone) !== twin)
  )
  return (
    <select
      id={id}
      value={value}
      disabled={disabled}
      aria-describedby={describedBy}
      onChange={e => onChange(e.target.value)}
    >
      <option value="">{blank}</option>
      {/* One saved under an older name than this browser lists. */}
      {value && !known.includes(value) ? <option value={value}>{labelOf(value)}</option> : null}
      {own && own !== value && known.includes(own) ? (
        <option value={own}>{labelOf(own)}</option>
      ) : null}
      {others.map(zone => (
        <option key={zone} value={zone}>
          {labelOf(zone)}
        </option>
      ))}
    </select>
  )
}
