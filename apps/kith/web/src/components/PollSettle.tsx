import { useState } from 'react'
import { usePollSettle } from '../inbox.ts'
import { fullWhen, stamp } from '../format.ts'
import { useMissing } from '../missing.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { SendButton } from './SendButton.tsx'
import { Failed } from './Notice.tsx'

/** A date of a poll, and how it is doing. */
export interface PollSettleDate {
  id: string
  startsAt: number
  yes: number
  proposed: boolean
}

/**
 * Settle a date poll of a campaign you run: pick its date, or none of them. The
 * poll's post in Discord does the same, for a campaign that has one.
 */
export function PollSettle({
  pollId,
  movesSession,
  closeOnly = false,
  dates,
  roster,
  onDone,
  onRefused,
  onCancel
}: {
  pollId: string
  /** Whether it moves a session, or finds the campaign its first day. */
  movesSession: boolean
  /** No date can win any more: its session is locked or over, or its campaign has started. */
  closeOnly?: boolean
  dates: readonly PollSettleDate[]
  roster: number
  onDone?: ((words: string) => void) | undefined
  onRefused?: ((error: Error) => void) | undefined
  onCancel: () => void
}) {
  const settle = usePollSettle()
  // The one date in front, when only one is: a tie is the GM's to break.
  const leading = dates.filter(date => date.proposed)
  const [picked, setPicked] = useState(leading.length === 1 ? (leading[0]?.id ?? null) : null)
  const first = `settle-${pollId}-first`
  const needs = useMissing({ [first]: !picked && 'Pick a date.' })
  const send = (dateId: string | null) =>
    settle.mutate(
      { pollId, dateId },
      {
        onSuccess: () => {
          const date = dates.find(row => row.id === dateId)
          onDone?.(
            !date
              ? movesSession && !closeOnly
                ? 'The poll is closed and the session stays where it was.'
                : 'The poll is closed, with no date picked.'
              : movesSession
                ? `It moves to ${stamp(date.startsAt)} within the minute.`
                : `The first session is ${stamp(date.startsAt)}.`
          )
        },
        onError: error => onRefused?.(error)
      }
    )
  const failed = settle.error ? <Failed>{settle.error.message}</Failed> : null
  if (closeOnly)
    return (
      <div className="stack gap-8">
        <p>
          {movesSession
            ? 'That session can’t move any more: it’s locked or over, or every date here has gone.'
            : 'No date here can be the first one any more: the campaign has its regular time, or they have all gone.'}
        </p>
        {failed}
        <div className="row">
          <SendButton variant="primary" sending={settle.isPending} onClick={() => send(null)}>
            Close the poll
          </SendButton>
          <SendButton sending={settle.isPending} onClick={onCancel}>
            Cancel
          </SendButton>
        </div>
      </div>
    )
  return (
    <form
      className="stack gap-8"
      onSubmit={event => {
        event.preventDefault()
        if (needs.ready()) send(picked)
      }}
    >
      <fieldset className="poll-dates">
        <legend>{movesSession ? 'New date for the session' : 'Date of the first session'}</legend>
        {dates.map((date, i) => (
          <label key={date.id} className="check">
            <input
              type="radio"
              {...(i === 0 ? { id: first, ...needs.mark(first) } : {})}
              name={`settle-${pollId}`}
              checked={picked === date.id}
              onChange={() => setPicked(date.id)}
            />
            <span>{fullWhen(date.startsAt)}</span>
            <span className="muted num">
              {date.yes} of {roster} can
            </span>
          </label>
        ))}
        {needs.say(first)}
      </fieldset>
      {failed}
      <div className="row">
        <SubmitButton variant="primary" sending={settle.isPending}>
          Pick this date
        </SubmitButton>
        <SendButton sending={settle.isPending} onClick={() => send(null)}>
          {movesSession ? 'Keep the date it has' : 'None of these'}
        </SendButton>
        <SendButton sending={settle.isPending} onClick={onCancel}>
          Cancel
        </SendButton>
      </div>
    </form>
  )
}
