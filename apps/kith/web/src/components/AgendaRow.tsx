import { Link } from '@tanstack/react-router'
import { useIntent, type AgendaRow as Row, type Intent } from '../api.ts'
import { comingDay, listed, sessionOf, spoken } from '../format.ts'
import { Refused } from './Refused.tsx'
import { SessionLine } from './SessionLine.tsx'
import { countWords, TallySquares } from './Squares.tsx'
import { ToTable } from './To.tsx'
import { SendButton } from './SendButton.tsx'
import { Failed } from './Notice.tsx'

/** How a session stands, where that isn't the usual: nearly every one is simply on, and says nothing. */
export function statusOf(row: Row): { label: string; tone: string } | null {
  if (row.state === 'CANCELLED') return { label: 'Called off', tone: 'out' }
  if (row.inJeopardy) {
    const short = row.quorum.required !== null ? row.quorum.required - row.quorum.saidIn : 0
    return { label: short > 0 ? `Needs ${short} more` : 'On hold', tone: 'maybe' }
  }
  return row.state === 'LOCKED' ? { label: 'Locked', tone: 'in' } : null
}

/**
 * Who can't make it. Whoever runs the campaign reads their names (`row.out`); anybody else only
 * how many, as an agenda row is shown to people who aren't at the table.
 */
export function outWords(row: Row): string | null {
  if (row.state === 'CANCELLED') return null
  const you = row.myIntent === 'out' && !row.ghost
  const others = row.quorum.saidOut - (you ? 1 : 0)
  if (row.out?.length) return `${listed([...(you ? ['You'] : []), ...row.out])} can’t make it`
  if (others <= 0) return you ? 'You can’t make it' : null
  if (you) return `You and ${others} ${others === 1 ? 'other' : 'others'} can’t make it`
  return `${others} can’t make it`
}

/** How many are coming, then who can't make it: the names where they are told, else how many. */
export function Coming({ row }: { row: Row }) {
  if (row.state === 'CANCELLED') return null
  const count = countWords({ ...countedTally(row), out: 0 })
  const out = outWords(row)
  return (
    <>
      {count ? <span className="coming-count">{count}</span> : null}
      {count && out ? <span className="coming-count">, </span> : null}
      {out}
    </>
  )
}

/** Silence counts as coming, so a session is on until somebody says they can't make it. */
export const silenceIsYes = (row: Row) => row.quorum.rule === 'unanimous'

/** The answers as the campaign counts them: where silence means yes, who has said nothing is coming. */
export const countedTally = (row: Row): Row['tally'] =>
  silenceIsYes(row) ? { ...row.tally, in: row.tally.in + row.tally.noReply, noReply: 0 } : row.tally

/** A session that needs yeses it doesn't have, and you haven't said. */
export const needsAnswer = (row: Row) =>
  row.canAnswer && row.myIntent === null && !silenceIsYes(row) && !row.quorum.met

const ASKING = 'It’s on hold while the party picks another date.'
const GM_DECIDES = 'On hold until the GM decides.'

/** Why it's on hold, where somebody else is out: with everybody back in only its GM can say it's on, and nobody has to act. */
export function holdLine(row: Row): string | null {
  if (!row.inJeopardy) return null
  if (row.moving) return ASKING
  if (row.quorum.saidOut <= (row.myIntent === 'out' ? 1 : 0)) return null
  return row.role === 'gm' ? 'It’s on hold until you decide.' : GM_DECIDES
}

/** What stands under your answer while you're in: why it's on hold, or that you needn't say a thing. */
export const standLine = (row: Row): string =>
  holdLine(row) ?? 'You’re down as coming unless you say you can’t.'

/** And once you can't make it: who hears of it, and what they do about it. */
export function outLine(row: Row, gm = 'Your GM'): string {
  // While a poll is open nobody is asked to decide, and one that was on stays on.
  if (row.moving) return row.inJeopardy ? ASKING : 'The party is picking another date.'
  // Played without you already, so what holds it up is somebody else.
  if (row.excused) return row.inJeopardy ? GM_DECIDES : `${gm} knows, and it’s on without you.`
  return row.role === 'gm' ? 'It’s on hold until you decide.' : `${gm} knows, and will decide.`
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
    <div className="stack gap-4">
      {near.map((row, i) => (
        <p key={row.sessionId}>
          {named
            ? `${spoken(row.title, row.campaignName)}, ${comingDay(row.startsAt)},`
            : comingDay(row.startsAt)}{' '}
          is called off.
          {last && i === near.length - 1 ? ' Nothing else on the calendar yet.' : null}
        </p>
      ))}
    </div>
  )
}

/** What a ghost reads where their answer would be. */
export const NOT_PLAYING =
  'You’re marked as not playing in this campaign. If that’s wrong, tell your GM.'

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
  const called = spoken(row.title, row.campaignName)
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
          label={`${out ? 'I can make it' : 'I can’t make it'}: ${called}, ${comingDay(row.startsAt)}`}
          onClick={() => choose(out ? 'in' : 'out')}
        >
          {out ? 'I can make it' : 'I can’t make it'}
        </SendButton>
      ) : (
        // biome-ignore lint/a11y/useSemanticElements: a row of buttons, styled as one segmented control; a fieldset would add a legend and its own box
        <div
          className="segmented"
          role="group"
          aria-label={`Your answer for ${called}, ${comingDay(row.startsAt)}`}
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
  const called = spoken(row.title, row.campaignName)
  if (row.myIntent !== 'out')
    return row.myIntent === 'in' ? `You’re in for ${called}.` : `You said maybe to ${called}.`
  return silenceIsYes(row) && row.inJeopardy
    ? `You can’t make ${called}. It’s on hold.`
    : `You’re out for ${called}.`
}

/**
 * One session as a line of a list, the same on every page: when, what, how it stands where that
 * isn't the usual, and your own answer where it is yours to give. A press moves nothing: what it
 * changes has its room from the start (`.session-row` in styles.css).
 */
export function AgendaRow({
  row,
  answer = true,
  circle = null,
  within = null,
  monthly = false,
  near = false,
  away = null,
  outsider = false,
  opens = row.role === 'gm'
}: {
  /** To somebody not in the campaign, on its own page: how the party answered isn't told. */
  outsider?: boolean
  row: Row
  /** Whether its page is theirs to open: its GM's, and a circle's owner's on the campaign's own page. */
  opens?: boolean
  /** The campaign whose own page this is on, so its name is not said again on every row. */
  within?: string | null
  /** The circle's name, when the reader has more than one to tell apart. */
  circle?: string | null
  answer?: boolean
  /** Under its month's heading, so its day needs no month. */
  monthly?: boolean
  /** The next one there is: says how far off. */
  near?: boolean
  /** For its GM: who is away then and hasn't answered. */
  away?: string | null | undefined
}) {
  const intent = useIntent()
  const status = statusOf(row)
  const session = sessionOf(row.title, within ?? row.campaignName ?? '')
  const off = row.state === 'CANCELLED'
  const { met, required, saidIn } = row.quorum
  const short = !off && !status && !met && required !== null ? required - saidIn : 0
  const runs = opens && row.campaignId !== null
  const toSession = (words: string, className = '') => (
    <Link
      className={className}
      to="/games/$slug/sessions/$sessionId"
      params={{ slug: row.campaignId ?? '', sessionId: row.sessionId }}
    >
      {words}
    </Link>
  )
  // Where its GM moves it, locks it or calls it off: the one way there on the row.
  const name = session === null ? null : runs ? toSession(session) : session
  const title =
    within !== null ? (
      // On its campaign's own page, a link would only lead back there.
      runs ? (
        toSession(session ?? row.title, 'title-link to-session')
      ) : (
        <strong>{session ?? row.title}</strong>
      )
    ) : row.campaignId ? (
      <ToTable kind="campaign" id={row.campaignId} className="title-link">
        {row.campaignName ?? row.title}
      </ToTable>
    ) : (
      <strong>{row.title}</strong>
    )
  return (
    <SessionLine
      startsAt={row.startsAt}
      monthly={monthly}
      near={near}
      off={off}
      title={
        <>
          {title}
          {row.role === 'gm' && within === null ? <span className="gm-word"> GM</span> : null}
        </>
      }
      under={[
        within === null ? (name ?? (runs ? toSession('Session page') : null)) : null,
        row.location,
        circle,
        away,
        answer && row.ghost && !off ? NOT_PLAYING : null
      ]}
      note={row.note}
      status={
        <>
          {off || outsider ? null : <TallySquares tally={countedTally(row)} />}
          {status ? <span className={`pill ${status.tone}`}>{status.label}</span> : null}
          {short > 0 && !outsider ? <span className="muted">Needs {short} more</span> : null}
        </>
      }
      out={outsider ? null : <Coming row={row} />}
      action={
        answer && row.canAnswer && takesAnswers(row) ? (
          <Answers row={row} intent={intent} simple={silenceIsYes(row)} />
        ) : null
      }
    >
      {intent.error ? (
        <Failed style={{ gridColumn: '1 / -1' }}>
          <Refused error={intent.error} />
        </Failed>
      ) : null}
    </SessionLine>
  )
}
