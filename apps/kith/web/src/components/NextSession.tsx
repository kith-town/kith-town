import { useIntent, type AgendaRow as Row } from '../api.ts'
import { dayAndTime, sessionOf } from '../format.ts'
import {
  Answers,
  NOT_PLAYING,
  countedTally,
  holdLine,
  outLine,
  silenceIsYes,
  outWords,
  standLine,
  statusOf,
  takesAnswers
} from './AgendaRow.tsx'
import { Failed } from './Notice.tsx'
import { Refused } from './Refused.tsx'
import { SessionNote } from './SessionNote.tsx'
import { TallySquares } from './Squares.tsx'

/** The next session, on Home and on its campaign's Overview: when, who is coming, and your own answer. */
export function NextSession({
  row,
  campaign,
  gm,
  within = false
}: {
  row: Row
  campaign: string | undefined
  /** Who runs it, to say who hears of an answer. */
  gm?: string | undefined
  /** On its campaign's own page, where whoever runs it knows they do. */
  within?: boolean
}) {
  const intent = useIntent()
  const status = statusOf(row)
  const session = campaign ? sessionOf(row.title, campaign) : null
  const where = [session, row.location].filter(Boolean).join(', ')
  const yours = row.role === 'gm' && !within
  const silenceIsIn = silenceIsYes(row)
  const out = row.myIntent === 'out'
  const answers = row.canAnswer && takesAnswers(row)
  // For whoever is in it with nothing to press: a passer-by sees that it's on hold, and no more.
  const why = !answers && silenceIsIn && row.role ? holdLine(row) : null
  const tally = countedTally(row)
  const whoIsOut = outWords(row)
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
        <SessionNote note={row.note} />
      </div>
      {/* As tall as the pill, which comes and goes. */}
      <div className="row gap-12" style={{ minHeight: 22 }}>
        <TallySquares tally={tally} />
        {silenceIsIn ? (
          whoIsOut && <span className="session-out">{whoIsOut}</span>
        ) : (
          <span aria-hidden="true">{count}</span>
        )}
        {status ? <span className={`pill ${status.tone}`}>{status.label}</span> : null}
      </div>
      {answers ? (
        <div className="row">
          <Answers row={row} intent={intent} simple={silenceIsIn} size="md" />
        </div>
      ) : null}
      {/* Both lines keep their room, so pressing the button changes the words and moves nothing. */}
      {answers && silenceIsIn ? (
        <div className="either muted">
          <p hidden={out}>{standLine(row)}</p>
          <p hidden={!out}>{outLine(row, gm)}</p>
        </div>
      ) : null}
      {why ? <p className="muted">{why}</p> : null}
      {row.ghost && row.state !== 'CANCELLED' ? <p className="muted">{NOT_PLAYING}</p> : null}
      {intent.error ? (
        <Failed>
          <Refused error={intent.error} />
        </Failed>
      ) : null}
    </>
  )
}
