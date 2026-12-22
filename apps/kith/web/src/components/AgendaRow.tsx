import { Link } from '@tanstack/react-router'
import { useIntent, type AgendaRow as Row, type Intent } from '../api.ts'
import { sessionOf, time } from '../format.ts'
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

/** Silence counts as coming, so a session is on until somebody says they can't make it. */
export const silenceIsYes = (row: Row) => row.quorum.rule === 'unanimous'

/** The answers as the campaign counts them: where silence means yes, who has said nothing is coming. */
export const countedTally = (row: Row): Row['tally'] =>
  silenceIsYes(row) ? { ...row.tally, in: row.tally.in + row.tally.noReply, noReply: 0 } : row.tally

/** A session that needs yeses it doesn't have, and you haven't said. */
export const needsAnswer = (row: Row) =>
  row.canAnswer && row.myIntent === null && !silenceIsYes(row) && !row.quorum.met

/** Who is coming, in the words of the campaign's own rule; nothing once it is called off. */
export function comingLine({ state, quorum }: Row): string | null {
  if (state === 'CANCELLED') return null
  if (quorum.rule === 'unanimous')
    return quorum.saidOut === 0 ? 'Everyone’s counted as coming' : `${quorum.saidOut} out`
  if (quorum.required !== null) return `${quorum.saidIn} in, needs ${quorum.required}`
  return `${quorum.saidIn} in so far`
}

/** What a ghost reads where their answer would be. */
export const NOT_PLAYING = 'You’re not down to play at the moment. Tell your GM if that’s wrong.'

/** Whether an answer to it still changes anything. */
export const takesAnswers = (row: Row): boolean =>
  row.state !== 'LOCKED' && row.state !== 'CANCELLED' && row.state !== 'PLAYED'

/**
 * Your answer to one session, saved the moment it is pressed: In, Maybe or Out, or
 * where silence is already "in" (`simple`), the one thing left to say.
 */
export function Answers({
  row,
  intent,
  simple = false,
  size = 'sm'
}: {
  row: Row
  intent: ReturnType<typeof useIntent>
  simple?: boolean
  size?: 'sm' | 'md'
}) {
  const choose = (value: Intent) => intent.mutate({ sessionId: row.sessionId, intent: value })
  const out = row.myIntent === 'out'
  if (simple)
    return (
      // One button that stays where it is: only its words change.
      <Button
        className="row-answer"
        size={size}
        disabled={intent.isPending}
        onClick={() => choose(out ? 'in' : 'out')}
      >
        {out ? 'Actually, I can' : 'I can’t make it'}
      </Button>
    )
  return (
    // biome-ignore lint/a11y/useSemanticElements: a row of buttons, styled as one segmented control; a fieldset would add a legend and its own box
    <div className="segmented" role="group" aria-label={`Your answer for ${row.title}`}>
      {(['in', 'maybe', 'out'] as const).map(value => (
        <Button
          key={value}
          data-answer={value}
          size={size}
          toggle
          pressed={row.myIntent === value}
          disabled={intent.isPending}
          onClick={() => choose(value)}
        >
          {value === 'in' ? 'In' : value === 'maybe' ? 'Maybe' : 'Out'}
        </Button>
      ))}
    </div>
  )
}

/** One session on the agenda, with your own In / Maybe / Out when it is yours. */
export function AgendaRow({
  row,
  answer = true,
  tally = true,
  simple = silenceIsYes(row),
  circle = null,
  within = null
}: {
  row: Row
  /** The campaign whose own page this is on, so its name is not said again on every row. */
  within?: string | null
  /** The circle's name, when the reader has more than one to tell apart. */
  circle?: string | null
  answer?: boolean
  tally?: boolean
  /**
   * One button instead of three: where silence is already "in", the only thing
   * a player needs to say is that they cannot make it, and take it back.
   */
  simple?: boolean
}) {
  const intent = useIntent()
  const status = statusOf(row)
  const title = (within ? sessionOf(row.title, within) : null) ?? row.title
  const taking = takesAnswers(row)
  const cantMakeIt = answer && row.canAnswer && taking && simple && row.myIntent === 'out'
  const under = [
    circle,
    row.location,
    cantMakeIt ? 'You can’t make it' : null,
    answer && row.ghost && row.state !== 'CANCELLED' ? NOT_PLAYING : null
  ].filter(Boolean)
  const coming = tally ? comingLine(row) : null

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
            {title}
          </ToTable>
        ) : (
          <span style={{ fontWeight: 600 }}>{title}</span>
        )}
        {under.length ? (
          <span className="muted" style={{ fontSize: 12 }}>
            {under.join(' · ')}
          </span>
        ) : null}
      </div>
      {coming ? (
        <div className="row" style={{ gap: 10 }}>
          <TallySquares tally={countedTally(row)} />
          <span style={{ fontSize: 13 }}>{coming}</span>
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
      {answer && row.canAnswer && taking ? (
        <Answers row={row} intent={intent} simple={simple} />
      ) : null}
      {intent.error ? (
        <p className="notice error" style={{ flex: '1 1 100%' }}>
          {intent.error.message}
        </p>
      ) : null}
    </article>
  )
}
