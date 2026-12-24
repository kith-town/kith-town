import { useIntent, type AgendaRow as Row } from '../api.ts'
import { dayAndTime, sessionOf } from '../format.ts'
import {
  Answers,
  NOT_PLAYING,
  countedTally,
  holdLine,
  silenceIsYes,
  outWords,
  statusOf,
  takesAnswers
} from './AgendaRow.tsx'
import { Failed } from './Notice.tsx'
import { Refused } from './Refused.tsx'
import { TallySquares } from './Squares.tsx'

/** The next session, on Home and on its campaign's Overview: when, who is coming, and your own answer. */
export function NextSession({
  row,
  campaign,
  within = false
}: {
  row: Row
  campaign: string | undefined
  /** On its campaign's own page, where whoever runs it knows they do. */
  within?: boolean
}) {
  const intent = useIntent()
  const status = statusOf(row)
  const session = campaign ? sessionOf(row.title, campaign) : null
  const where = [session, row.location].filter(Boolean).join(', ')
  const yours = row.role === 'gm' && !within
  const silenceIsIn = silenceIsYes(row)
  const out = silenceIsIn && row.canAnswer && row.myIntent === 'out'
  const held = holdLine(row) ?? (out ? 'You can’t make it' : null)
  const tally = countedTally(row)
  const others = outWords(row, { others: true })
  const count = [
    `${tally.in} in`,
    tally.maybe ? `${tally.maybe} maybe` : null,
    tally.out ? `${tally.out} out` : null,
    tally.noReply ? `${tally.noReply} to answer` : null
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <>
      <div>
        <p className="when">{dayAndTime(row.startsAt)}</p>
        {where || yours ? (
          <p className="muted">
            {where}
            {where && yours ? <span aria-hidden="true"> · </span> : null}
            {yours ? <span className="gm-word">GM</span> : null}
          </p>
        ) : null}
      </div>
      {/* As tall as the pill, which comes and goes. */}
      <div className="row" style={{ gap: 10, minHeight: 22 }}>
        <TallySquares tally={tally} />
        {silenceIsIn ? (
          others && <span className="session-out">{others}</span>
        ) : (
          <span aria-hidden="true">{count}</span>
        )}
        {status ? <span className={`pill ${status.tone}`}>{status.label}</span> : null}
      </div>
      {/* Beside the button, so what pressing it says moves nothing below. */}
      {held || (row.canAnswer && takesAnswers(row)) ? (
        <div className="row" style={{ gap: 12 }}>
          {row.canAnswer && takesAnswers(row) ? (
            <Answers row={row} intent={intent} simple={silenceIsIn} size="md" />
          ) : null}
          {held ? <p className="muted">{held}</p> : null}
        </div>
      ) : null}
      {row.ghost && row.state !== 'CANCELLED' ? <p className="muted">{NOT_PLAYING}</p> : null}
      {intent.error ? (
        <Failed>
          <Refused error={intent.error} />
        </Failed>
      ) : null}
    </>
  )
}
