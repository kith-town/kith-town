import { Link } from '@tanstack/react-router'
import { useIntent, type AgendaRow as Row, type Intent } from '../api.ts'
import { time } from '../format.ts'
import { TallySquares } from './Squares.tsx'
import { ToTable } from './To.tsx'
import { Button } from '@kithtown/ui/react/button'

export function statusOf(row: Row): { label: string; tone: string } {
  if (row.state === 'CANCELLED') return { label: 'Called off', tone: 'out' }
  if (row.inJeopardy) {
    const short = row.quorum.required !== null ? row.quorum.required - row.quorum.saidIn : 0
    return { label: short > 0 ? `Needs ${short} more` : 'On hold', tone: 'maybe' }
  }
  if (row.quorum.confirmed || row.state === 'CONFIRMED') return { label: 'Confirmed', tone: 'in' }
  if (row.state === 'LOCKED') return { label: 'Locked', tone: 'in' }
  // The usual state of nearly every session, so it says so quietly.
  return { label: 'Scheduled', tone: '' }
}

/** One session on the agenda, with your own In / Maybe / Out when it is yours. */
export function AgendaRow({
  row,
  answer = true,
  tally = true,
  simple = false,
  circle = null
}: {
  row: Row
  /** The circle's name, when the reader has more than one to tell apart. */
  circle?: string | null
  answer?: boolean
  tally?: boolean
  /**
   * One button instead of three. On a roster silence is already "in", so the
   * only thing a player needs to say is that they cannot make it, and take it back.
   */
  simple?: boolean
}) {
  const intent = useIntent()
  const status = statusOf(row)
  const taking = row.state !== 'LOCKED' && row.state !== 'CANCELLED' && row.state !== 'PLAYED'
  const oneButton = answer && row.canAnswer && taking && simple
  const cantMakeIt = oneButton && row.myIntent === 'out'
  const under = [circle, row.location, cantMakeIt ? 'You can’t make it' : null].filter(Boolean)
  const choose = (value: Intent) => intent.mutate({ sessionId: row.sessionId, intent: value })

  return (
    <article className={`panel-row${row.inJeopardy ? ' jeopardy' : ''}`}>
      <span className="num" style={{ minWidth: 72, fontSize: 15, whiteSpace: 'nowrap' }}>
        {time(row.startsAt)}
      </span>
      <div style={{ flex: '1 1 220px', display: 'flex', flexDirection: 'column' }}>
        {row.campaignId ? (
          <ToTable
            kind="campaign"
            id={row.campaignId}
            className="title-link"
            style={{ fontWeight: 600 }}
          >
            {row.title}
          </ToTable>
        ) : (
          <span style={{ fontWeight: 600 }}>{row.title}</span>
        )}
        {under.length ? (
          <span className="muted" style={{ fontSize: 12 }}>
            {under.join(' · ')}
          </span>
        ) : null}
      </div>
      {tally ? (
        <div className="row" style={{ gap: 10 }}>
          <TallySquares tally={row.tally} />
          <span className="num" style={{ fontSize: 13 }}>
            {row.tally.in} / {row.rosterSize}
          </span>
        </div>
      ) : null}
      {row.role === 'gm' ? (
        row.campaignId ? (
          // Where its GM moves it, locks it or calls it off.
          <Link
            className="pill lead"
            to="/tables/$id/sessions/$sessionId"
            params={{ id: row.campaignId, sessionId: row.sessionId }}
          >
            You run it
          </Link>
        ) : (
          <span className="pill lead">You run it</span>
        )
      ) : null}
      <span className={`pill ${status.tone}`}>{status.label}</span>
      {oneButton ? (
        // One button that stays where it is: only its words change.
        <Button
          className="row-answer"
          size="sm"
          disabled={intent.isPending}
          onClick={() => choose(cantMakeIt ? 'in' : 'out')}
        >
          {cantMakeIt ? 'Actually, I can' : 'I can’t make it'}
        </Button>
      ) : null}
      {answer && row.canAnswer && taking && !simple ? (
        // biome-ignore lint/a11y/useSemanticElements: a row of buttons, styled as one segmented control; a fieldset would add a legend and its own box
        <div className="segmented" role="group" aria-label={`Your answer for ${row.title}`}>
          {(['in', 'maybe', 'out'] as const).map(value => (
            <Button
              key={value}
              data-answer={value}
              size="sm"
              toggle
              pressed={row.myIntent === value}
              disabled={intent.isPending}
              onClick={() => choose(value)}
            >
              {value === 'in' ? 'In' : value === 'maybe' ? 'Maybe' : 'Out'}
            </Button>
          ))}
        </div>
      ) : null}
      {intent.error ? (
        <p className="notice error" style={{ flex: '1 1 100%' }}>
          {intent.error.message}
        </p>
      ) : null}
    </article>
  )
}
