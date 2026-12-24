import { useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { useCancelSession, type AgendaRow as Row } from '../api.ts'
import { comingDay, sessionOf } from '../format.ts'
import { SendButton } from './SendButton.tsx'
import { useOpening } from '../opening.ts'
import { Failed } from './Notice.tsx'

/** Organisers only: call off one session, the same cancel the console makes. */
export function CancelSession({ row }: { row: Row }) {
  const cancel = useCancelSession()
  const [asking, setAsking] = useState(false)
  const { opener, opened } = useOpening(asking)
  const name = sessionOf(row.title, row.campaignName ?? '') ?? 'the session'
  if (row.state === 'CANCELLED' || row.state === 'PLAYED') return null
  return (
    <div className="row" style={{ gap: 10, padding: '0 16px 12px', justifyContent: 'flex-end' }}>
      {asking ? (
        <>
          <span ref={opened} className="muted" style={{ fontSize: 13 }}>
            Call off {name}, {comingDay(row.startsAt)}? It comes off everyone’s calendar.
          </span>
          <SendButton
            variant="danger"
            size="sm"
            sending={cancel.isPending}
            onClick={() => cancel.mutate(row.sessionId, { onSuccess: () => setAsking(false) })}
          >
            Call it off
          </SendButton>
          <Button size="sm" onClick={() => setAsking(false)}>
            Keep it
          </Button>
        </>
      ) : (
        <Button
          ref={opener()}
          size="sm"
          label={`Call it off: ${name}, ${comingDay(row.startsAt)}`}
          onClick={() => setAsking(true)}
        >
          Call it off
        </Button>
      )}
      {cancel.error ? <Failed style={{ flex: '1 1 100%' }}>{cancel.error.message}</Failed> : null}
    </div>
  )
}
