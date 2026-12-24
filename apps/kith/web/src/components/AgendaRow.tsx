import { Link } from '@tanstack/react-router'
import { useIntent, type AgendaRow as Row, type Intent } from '../api.ts'
import { comingDay, sessionOf, time } from '../format.ts'
import { Refused } from './Refused.tsx'
import { TallySquares } from './Squares.tsx'
import { ToTable } from './To.tsx'
import { SendButton } from './SendButton.tsx'
import { Failed } from './Notice.tsx'

export function statusOf(row: Row): { label: string; tone: string } {
  if (row.state === 'CANCELLED') return { label: 'Called off', tone: 'out' }
  if (row.inJeopardy) {
    const short = row.quorum.required !== null ? row.quorum.required - row.quorum.saidIn : 0
    return { label: short > 0 ? `Needs ${short} more` : 'On hold', tone: 'maybe' }
  }
  // On by its GM's word (locked, or played without somebody) or by its yeses.
  if (row.state === 'LOCKED' || row.state === 'CONFIRMED')
    return { label: silenceIsYes(row) || row.state === 'LOCKED' ? 'On' : 'Confirmed', tone: 'in' }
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
  const said = `${quorum.saidIn} in${quorum.saidOut ? `, ${quorum.saidOut} out` : ''}`
  return quorum.required !== null ? `${said}, needs ${quorum.required}` : `${said} so far`
}

/** Your own "out" is in the way: not one the GM already plays without, nor a ghost's. */
const youHoldIt = (row: Row) => row.myIntent === 'out' && !row.excused && !row.ghost

/** Why it is on hold and what happens next, as whoever reads it stands; nothing when it isn't, or a count decides. */
export function holdLine(row: Row): string | null {
  // For whoever is at the table: a passer-by sees that it's on hold, and no more.
  if (!row.inJeopardy || !silenceIsYes(row) || !row.role) return null
  if (row.moving) return 'It’s on hold while the table picks another date.'
  // Everybody is back in, and only its GM can say it's on.
  if (row.quorum.met) return null
  const out = youHoldIt(row)
  if (row.role === 'gm')
    return `${out ? 'You' : 'Somebody'} can’t make it, so it’s on hold until you decide.`
  // Short, as it takes the place of a shorter line the moment they press the button.
  if (out) return 'You can’t make it. Your GM decides.'
  return 'Somebody can’t make it, so it’s on hold while the GM decides: play without them, find a new date, or call it off.'
}

/** The next session that is on, what follows it, and those called off before it: whoever hasn't heard is still to be told. */
export function nextOn(rows: Row[]): { next: Row | undefined; off: Row[]; later: Row[] } {
  const on = rows.filter(row => row.state !== 'CANCELLED')
  const next = on[0]
  const at = next ? rows.indexOf(next) : rows.length
  // Called off and added again for the same day: the campaign plays that day, so it isn't off.
  const plays = (off: Row) =>
    on.some(
      row =>
        row.campaignId === off.campaignId && comingDay(row.startsAt) === comingDay(off.startsAt)
    )
  return { next, off: rows.slice(0, at).filter(row => !plays(row)), later: rows.slice(at + 1) }
}

/** Says each of these is off, until its evening has passed. */
export function CalledOff({
  off,
  last,
  named = false
}: {
  off: Row[]
  /** Nothing comes after them. */
  last: boolean
  /** Say which session, where more than one campaign's are shown. */
  named?: boolean
}) {
  if (off.length === 0) return null
  // A season called off isn't read out: the nearest say enough.
  const near = off.slice(0, 3)
  return (
    <div className="stack" style={{ gap: 2 }}>
      {near.map((row, i) => (
        <p key={row.sessionId}>
          {named ? `${row.title}, ${comingDay(row.startsAt)},` : comingDay(row.startsAt)} is called
          off.
          {last && i === near.length - 1 ? ' Nothing else on the calendar yet.' : null}
        </p>
      ))}
    </div>
  )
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
  const choose = (value: Intent) =>
    intent.mutate({ sessionId: row.sessionId, intent: value, startsAt: row.startsAt })
  const out = row.myIntent === 'out'
  // Said once the answer is in and the row shows what came of it.
  const said = intent.isSuccess && intent.variables.intent === row.myIntent ? answerSaid(row) : null
  return (
    <>
      <span className="visually-hidden" role="status">
        {said}
      </span>
      {simple ? (
        // One button that stays where it is: only its words change.
        <SendButton
          className="row-answer"
          size={size}
          sending={intent.isPending}
          label={`${out ? 'Actually, I can' : 'I can’t make it'}: ${row.title}, ${comingDay(row.startsAt)}`}
          onClick={() => choose(out ? 'in' : 'out')}
        >
          {out ? 'Actually, I can' : 'I can’t make it'}
        </SendButton>
      ) : (
        // biome-ignore lint/a11y/useSemanticElements: a row of buttons, styled as one segmented control; a fieldset would add a legend and its own box
        <div
          className="segmented"
          role="group"
          aria-label={`Your answer for ${row.title}, ${comingDay(row.startsAt)}`}
        >
          {(['in', 'maybe', 'out'] as const).map(value => (
            <SendButton
              key={value}
              data-answer={value}
              size={size}
              toggle
              pressed={row.myIntent === value}
              sending={intent.isPending}
              onClick={() => choose(value)}
            >
              {value === 'in' ? 'In' : value === 'maybe' ? 'Maybe' : 'Out'}
            </SendButton>
          ))}
        </div>
      )}
    </>
  )
}

/** What a screen reader hears of your answer: the rest of the page shows it. */
function answerSaid(row: Row): string {
  if (row.myIntent !== 'out')
    return row.myIntent === 'in' ? `You’re in for ${row.title}.` : `You said maybe to ${row.title}.`
  return silenceIsYes(row) && row.inJeopardy
    ? `You can’t make ${row.title}. It’s on hold.`
    : `You’re out for ${row.title}.`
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
  const held = answer ? holdLine(row) : null
  const under = [
    circle,
    // No place for whoever isn't going: what happens next fits in its line instead.
    held && youHoldIt(row) ? null : row.location,
    held ?? (cantMakeIt ? 'You can’t make it' : null),
    answer && row.ghost && row.state !== 'CANCELLED' ? NOT_PLAYING : null
  ].filter(Boolean)
  const coming = tally ? comingLine(row) : null

  return (
    <article className={`panel-row${row.inJeopardy ? ' jeopardy' : ''}`}>
      <span className="num" style={{ minWidth: 72, fontSize: 15, whiteSpace: 'nowrap' }}>
        {time(row.startsAt)}
      </span>
      <div style={{ flex: '1 1 220px', display: 'flex', flexDirection: 'column' }}>
        {/* On its campaign's own page, a link would only lead back there. */}
        {row.campaignId && within === null ? (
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
            to="/games/$slug/sessions/$sessionId"
            params={{ slug: row.campaignId, sessionId: row.sessionId }}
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
        <Failed style={{ flex: '1 1 100%' }}>
          <Refused error={intent.error} />
        </Failed>
      ) : null}
    </article>
  )
}
