import { Decide } from './Decide.tsx'
import { useIntent, type AgendaRow as Row } from '../api.ts'
import { dayAndTime, sessionOf } from '../format.ts'
import {
  Answers,
  Coming,
  NOT_PLAYING,
  countedTally,
  holdLine,
  outLine,
  silenceIsYes,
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
  within = false,
  outsider = false,
  titled = false
}: {
  row: Row
  campaign: string | undefined
  /** Who runs it, to say who hears of an answer. */
  gm?: string | undefined
  /** On its campaign's own page, where whoever runs it knows they do. */
  within?: boolean
  /** To somebody not in the campaign: how the party answered isn't told. */
  outsider?: boolean
  /** Its day and hour are the page's headline already. */
  titled?: boolean
}) {
  const intent = useIntent()
  const status = statusOf(row)
  const session = campaign ? sessionOf(row.title, campaign) : null
  // With its time in the page's headline, its name leads here.
  const headline = session ?? row.location
  const where = (titled ? [session && row.location] : [session, row.location])
    .filter(Boolean)
    .join(', ')
  const yours = row.role === 'gm' && !within
  const silenceIsIn = silenceIsYes(row)
  const out = row.myIntent === 'out'
  // Held, with somebody out: what its GM does about it, which on its campaign's page stands below.
  const decides = !within && row.role === 'gm' && row.inJeopardy && !row.moving
  // While it waits on them, the answer a GM has to give is what to do about it.
  const answers = row.canAnswer && takesAnswers(row) && (!decides || out)
  // For whoever is in it with nothing to press: a passer-by sees that it's on hold, and no more.
  const why = !answers && !decides && silenceIsIn && row.role ? holdLine(row) : null
  return (
    <>
      <div>
        {headline || (!titled && dayAndTime(row.startsAt)) ? (
          <p className="when">{titled ? headline : dayAndTime(row.startsAt)}</p>
        ) : null}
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
      {outsider ? (
        row.inJeopardy && <p>It’s on hold.</p>
      ) : (
        <div className="stack gap-4">
          <div className="row gap-12" style={{ minHeight: 22 }}>
            <TallySquares tally={countedTally(row)} />
            {status ? <span className={`pill ${status.tone}`}>{status.label}</span> : null}
          </div>
          <p className="session-out">
            <Coming row={row} />
          </p>
        </div>
      )}
      {decides ? <Decide row={row} /> : null}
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
