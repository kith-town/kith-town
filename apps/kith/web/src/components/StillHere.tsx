import { Button } from '@kithtown/ui/react/button'

/** Over a form that opened with what was left unsaved in it. */
export function StillHere({
  left,
  busy = false
}: {
  left: { moved?: boolean; discard: () => void } | null
  busy?: boolean
}) {
  if (!left) return null
  return (
    <div className="row" style={{ alignItems: 'center' }}>
      <p className="notice" role="status">
        Your unsaved changes are still here.
        {left.moved ? ' Something else was saved since, and saving yours replaces it.' : ''}
      </p>
      <Button size="sm" disabled={busy} onClick={left.discard}>
        Discard
      </Button>
    </div>
  )
}
