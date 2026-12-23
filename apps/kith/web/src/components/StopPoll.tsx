import { useState } from 'react'
import { Confirm } from '@kithtown/ui/react/confirm'
import { stamp } from '../format.ts'
import { usePollSettle } from '../inbox.ts'
import { SendButton } from './SendButton.tsx'

/** Ends a date poll with no date picked: its session stays where it is. */
export function StopPoll({
  pollId,
  session,
  slot,
  onDone,
  onRefused
}: {
  pollId: string
  session: { title: string; startsAt: number }
  slot?: string
  onDone?: (words: string) => void
  onRefused?: (error: Error) => void
}) {
  const settle = usePollSettle()
  const [asking, setAsking] = useState(false)
  return (
    <>
      <SendButton
        {...(slot ? { slot } : {})}
        type="button"
        sending={settle.isPending}
        onClick={() => setAsking(true)}
      >
        Stop this poll
      </SendButton>
      <Confirm
        open={asking}
        heading="Stop this poll?"
        message={`Nobody can answer it any more, and ${session.title} stays on ${stamp(session.startsAt)}.`}
        confirmLabel="Stop this poll"
        cancelLabel="Keep it open"
        onStConfirm={() => {
          setAsking(false)
          settle.mutate(
            { pollId, dateId: null },
            {
              onSuccess: () => onDone?.('The poll is closed and the session stays where it was.'),
              onError: error => onRefused?.(error)
            }
          )
        }}
        onStCancel={() => setAsking(false)}
      />
      {settle.error && !onRefused ? (
        <p className="notice error" role="alert">
          {settle.error.message}
        </p>
      ) : null}
    </>
  )
}
