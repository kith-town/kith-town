import { browserZone, zoneName } from '../zone.ts'

const byName = (a: string, b: string) => zoneName(a).localeCompare(zoneName(b))
let zones: string[] | undefined

/** What this browser lists, or an older one's own zone, which is all it can say. */
function knownZones(): string[] {
  const listed = Intl.supportedValuesOf?.('timeZone') ?? [browserZone() ?? 'UTC']
  zones ??= [...new Set([...listed, 'UTC'])].sort(byName)
  return zones
}

/** Every time zone the browser knows, by its city, so typing one finds it. `blank` is what choosing none means. */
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
  return (
    <select id={id} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
      <option value="">{blank}</option>
      {/* One saved under an older name than this browser lists. */}
      {value && !known.includes(value) ? <option value={value}>{zoneName(value)}</option> : null}
      {known.map(zone => (
        <option key={zone} value={zone}>
          {zoneName(zone)}
        </option>
      ))}
    </select>
  )
}
