import { useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { useCancelSession, type AgendaRow as Row } from '../api.ts'
import { stamp } from '../format.ts'

/** Organisers only: call off one session, the same cancel the console makes. */
export function CancelSession({ row }: { row: Row }) {
  const cancel = useCancelSession()
  const [asking, setAsking] = useState(false)
  if (row.state === 'CANCELLED' || row.state === 'PLAYED') return null
  return (
    <div className="row" style={{ gap: 10, padding: '0 16px 12px', justifyContent: 'flex-end' }}>
      {asking ? (
        <>
          <span className="muted" style={{ fontSize: 13 }}>
            Call off {stamp(row.startsAt)}? Discord and everyone’s calendars hear about it.
          </span>
          <Button
            variant="danger"
            size="sm"
            disabled={cancel.isPending}
            onClick={() => cancel.mutate(row.sessionId, { onSuccess: () => setAsking(false) })}
          >
            Yes, cancel it
          </Button>
          <Button size="sm" onClick={() => setAsking(false)}>
            Keep it
          </Button>
        </>
      ) : (
        <Button size="sm" onClick={() => setAsking(true)}>
          Cancel this session
        </Button>
      )}
      {cancel.error ? (
        <p className="notice error" style={{ flex: '1 1 100%' }}>
          {cancel.error.message}
        </p>
      ) : null}
    </div>
  )
}
