import { useEffect, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { useAvailability } from '../availability.ts'
import { Button } from '@kithtown/ui/react/button'
import { type InboxItem, usePollAnswer } from '../inbox.ts'
import { fullWhen, spoken, stamp } from '../format.ts'
import { PollSettle } from './PollSettle.tsx'
import { StopPoll } from './StopPoll.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { SendButton } from './SendButton.tsx'
import { useOpening } from '../opening.ts'

type PollItem = Extract<InboxItem, { kind: 'poll' }>

/**
 * An open date poll in the inbox: tick the dates you can make, and settle it if
 * you run the campaign. It stays until it stops taking answers, so anybody can
 * change their mind.
 */
export function InboxPoll({
  item,
  shell,
  onDone,
  onRefused
}: {
  item: PollItem
  shell: (heading: string, detail: ReactNode, actions?: ReactNode, below?: ReactNode) => ReactNode
  onDone: (words: ReactNode) => void
  onRefused: (error: Error) => void
}) {
  const [open, setOpen] = useState<'answer' | 'settle' | null>(null)
  const { opener, opened } = useOpening(open)
  const mine = item.dates.filter(date => date.mine).length
  const name = item.table?.name ?? 'the campaign'
  const close = () => setOpen(null)
  return shell(
    item.session
      ? `${spoken(item.session.title, item.table?.name)} needs a new date`
      : `When can ${name} play its first session?`,
    <>
      {item.session ? `It was ${stamp(item.session.startsAt)}. ` : null}
      {item.asks
        ? mine > 0
          ? `You can make ${mine} of ${item.dates.length} dates. `
          : item.answered
            ? 'You said none of the dates work. '
            : 'Pick every date you can make. '
        : item.over
          ? 'It has stopped taking answers. '
          : null}
      {!item.over && item.closesAt
        ? `${item.asks ? 'Answer' : 'Its players can answer'} by ${stamp(item.closesAt)}. `
        : null}
      {item.settles ? 'It’s yours to settle.' : null}
    </>,
    open ? null : (
      <span slot="actions">
        {item.settles ? (
          <>
            <Button ref={opener('settle')} variant="primary" onClick={() => setOpen('settle')}>
              {item.closeOnly ? 'Close the poll' : 'Pick the date'}
            </Button>{' '}
          </>
        ) : null}
        {item.asks ? (
          <Button
            ref={opener('answer')}
            variant={item.settles || item.answered ? undefined : 'primary'}
            onClick={() => setOpen('answer')}
          >
            {item.answered ? 'Change my dates' : 'Say which dates'}
          </Button>
        ) : null}
        {item.settles && item.session && !item.closeOnly ? (
          <>
            {' '}
            <StopPoll
              pollId={item.pollId}
              session={item.session}
              onDone={onDone}
              onRefused={onRefused}
            />
          </>
        ) : null}
      </span>
    ),
    open === 'answer' ? (
      <div ref={opened}>
        <Dates item={item} close={close} onDone={onDone} onRefused={onRefused} />
      </div>
    ) : open === 'settle' ? (
      <div ref={opened} className="panel inbox-form">
        <PollSettle
          pollId={item.pollId}
          movesSession={item.session !== null}
          closeOnly={item.closeOnly}
          dates={item.dates}
          roster={item.roster}
          onDone={onDone}
          onRefused={onRefused}
          onCancel={close}
        />
      </div>
    ) : null
  )
}

/** Its dates to tick, starting from what you said before. */
function Dates({
  item,
  close,
  onDone,
  onRefused
}: {
  item: PollItem
  close: () => void
  onDone: (words: ReactNode) => void
  onRefused: (error: Error) => void
}) {
  const answer = usePollAnswer()
  const own = useAvailability().data
  const said = item.dates.filter(date => date.mine).map(date => date.id)
  const [ticked, setTicked] = useState<readonly string[]>(said)
  // Answered somewhere else while this was open: start from that.
  const key = said.join()
  useEffect(() => setTicked(key ? key.split(',') : []), [key])
  return (
    <form
      className="panel inbox-form"
      onSubmit={event => {
        event.preventDefault()
        onDone(null)
        answer.mutate(
          { pollId: item.pollId, dates: [...ticked] },
          {
            onSuccess: () => {
              onDone(
                ticked.length > 0
                  ? `Saved: you can make ${ticked.length} of ${item.dates.length} dates.`
                  : 'Saved: none of them work for you.'
              )
              close()
            },
            onError: onRefused
          }
        )
      }}
    >
      <fieldset className="poll-dates">
        <legend>Which can you make?</legend>
        {item.dates.map(date => (
          <label key={date.id} className="check">
            <input
              type="checkbox"
              checked={ticked.includes(date.id)}
              onChange={event =>
                setTicked(
                  event.target.checked
                    ? [...ticked, date.id]
                    : ticked.filter(other => other !== date.id)
                )
              }
            />
            <span>{fullWhen(date.startsAt)}</span>
            <span className="muted num">
              {date.yes} of {item.roster} can
            </span>
          </label>
        ))}
      </fieldset>
      {own && own.days.length + own.away.length === 0 ? (
        <p className="muted small">
          <Link to="/account" hash="can-play">
            Say which days you can usually play
          </Link>
          , and your GM can start from those next time.
        </p>
      ) : null}
      <div className="row">
        <SubmitButton variant="primary" sending={answer.isPending}>
          {ticked.length > 0 ? 'Save my dates' : 'None of these work'}
        </SubmitButton>
        <SendButton sending={answer.isPending} onClick={close}>
          Cancel
        </SendButton>
      </div>
    </form>
  )
}
