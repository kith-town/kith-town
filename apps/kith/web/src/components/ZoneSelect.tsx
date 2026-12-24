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
  onChange
}: {
  id: string
  value: string
  blank: string
  disabled?: boolean
  onChange: (zone: string) => void
}) {
  const known = knownZones()
  const own = browserZone()
  const others = known.filter(zone => zone !== own || zone === value)
  return (
    <select id={id} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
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
