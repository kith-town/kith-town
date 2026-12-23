import { SendButton } from './SendButton.tsx'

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
      <SendButton size="sm" sending={busy} onClick={left.discard}>
        Discard
      </SendButton>
    </div>
  )
}
