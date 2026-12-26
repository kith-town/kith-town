import { type ReactNode, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { Month } from '@kithtown/ui/react/month'
import type { AgendaRow as Row } from '../api.ts'
import { dayOf, isoDay, monthName, sessionOf, spoken, time } from '../format.ts'
import { type PastEntry, shiftMonth, usePastMonth } from '../past.ts'
import { AgendaRow, statusOf } from './AgendaRow.tsx'
import { Unloaded } from './Notice.tsx'
import { SessionLine } from './SessionLine.tsx'
import { ToTable } from './To.tsx'

/**
 * How far ahead the agenda reads (src/hub/agenda.ts), so the month view does
 * not offer a month that is only unread. The rows' own days widen it.
 */
const HORIZON_DAYS = 42

/**
 * The agenda a month at a time: back to the first month your campaigns played in, and on to the
 * one the agenda's horizon ends in, as a month past it would look empty when it is only unread.
 */
export function AgendaMonth({
  rows,
  circleName,
  month,
  onMonth
}: {
  rows: Row[]
  circleName: (id: string) => string | null
  month: string | undefined
  onMonth: (month: string) => void
}) {
  const now = new Date()
  const today = isoDay(now)
  const thisMonth = today.slice(0, 7)
  const horizon = isoDay(new Date(now.getTime() + HORIZON_DAYS * 86_400_000)).slice(0, 7)
  const last = [horizon, ...rows.map(row => dayOf(row.startsAt).slice(0, 7))].sort().at(-1)!
  // The router keeps a search key it did not validate, so a month that is no month is checked here too.
  const real = month !== undefined && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
  const shown = real && month <= last ? month : thisMonth
  const back = shown <= thisMonth
  const past = usePastMonth(shown, back)
  const inShown = (session: { startsAt: number }) => dayOf(session.startsAt).startsWith(shown)
  const coming = rows.filter(inShown)
  const listed = new Set(coming.map(row => row.sessionId))
  const played = back
    ? (past.data?.rows ?? []).filter(row => inShown(row) && !listed.has(row.sessionId))
    : []
  const count = coming.length + played.length
  // A month whose answer is still out, or didn't come, isn't said to be empty.
  const known = !back || (past.isSuccess && !past.isPlaceholderData)
  const [day, setDay] = useState<string>()
  // A day pressed in another month is no longer the one shown.
  const pickedDay = day?.startsWith(shown) ? day : undefined
  const picked = (session: { startsAt: number }) =>
    pickedDay === undefined || dayOf(session.startsAt) === pickedDay
  const playedThen = played.filter(picked)
  const comingThen = coming.filter(picked)
  return (
    <section className="stack agenda-month" aria-label="Month">
      <div className="row gap-8 month-head">
        <h2>
          {monthName(shown)} {shown.slice(0, 4)}
        </h2>
        <Button
          size="sm"
          label="Earlier month"
          disabled={back && !past.data?.earlier}
          onClick={() => onMonth(shiftMonth(shown, -1))}
        >
          ‹
        </Button>
        <Button
          size="sm"
          label="Later month"
          disabled={shown >= last}
          onClick={() => onMonth(shiftMonth(shown, 1))}
        >
          ›
        </Button>
        <span className="muted small">
          {count > 0
            ? `${count} ${count === 1 ? 'session' : 'sessions'}`
            : !known
              ? null
              : shown > thisMonth
                ? 'Nothing this month in the next six weeks.'
                : 'Nothing this month.'}
        </span>
      </div>
      <Unloaded what="What you’ve played" query={past} />
      <Month
        month={shown}
        heading=""
        today={today}
        picked={pickedDay}
        onStPick={event => setDay(event.detail.date === pickedDay ? undefined : event.detail.date)}
      >
        {played.map(row => (
          <InDay key={row.sessionId} row={row} tone="past" says="played">
            {words => (
              <ToPlayed row={row} slot={dayOf(row.startsAt)} className={words.className}>
                {words.children}
              </ToPlayed>
            )}
          </InDay>
        ))}
        {coming.map(row => {
          const status = statusOf(row)
          return (
            <InDay
              key={row.sessionId}
              row={row}
              tone={status?.tone ?? ''}
              says={status?.label.toLowerCase()}
            >
              {words =>
                row.campaignId ? (
                  <ToTable
                    slot={dayOf(row.startsAt)}
                    kind="campaign"
                    id={row.campaignId}
                    {...words}
                  />
                ) : (
                  <span slot={dayOf(row.startsAt)} {...words} />
                )
              }
            </InDay>
          )
        })}
      </Month>
      {count > 0 ? (
        <div className="panel month-list" style={{ flexDirection: 'column' }} aria-live="polite">
          {playedThen.length + comingThen.length === 0 ? (
            <p className="empty">Nothing on this day.</p>
          ) : null}
          {playedThen.map(row => (
            <Played key={row.sessionId} row={row} />
          ))}
          {comingThen.map(row => (
            <AgendaRow key={row.sessionId} row={row} circle={circleName(row.circleId)} monthly />
          ))}
        </div>
      ) : null}
    </section>
  )
}

interface Words {
  className: string
  children: ReactNode
}

/** A session in its day: a short block, which says the rest to a screen reader. */
function InDay({
  row,
  tone,
  says,
  children
}: {
  row: Pick<Row, 'title' | 'startsAt' | 'campaignName' | 'role'>
  tone: string
  says: string | undefined
  children: (words: Words) => ReactNode
}) {
  const gm = row.role === 'gm'
  const session = sessionOf(row.title, row.campaignName ?? '')
  return children({
    className: `month-session ${tone}`,
    children: (
      <>
        <span className="visually-hidden">
          {[
            `${time(row.startsAt)} ${spoken(row.title, row.campaignName)}`,
            says,
            gm ? 'you’re its GM' : null
          ]
            .filter(Boolean)
            .join(', ')}
        </span>
        <span aria-hidden="true">
          <span className="num">
            {time(row.startsAt)}
            {gm ? <span className="gm-word"> GM</span> : null}
          </span>{' '}
          {session ? row.campaignName : row.title}
          {session ? <span className="muted"> {session}</span> : null}
        </span>
      </>
    )
  })
}

/** To a session already played: its own page for whoever runs it, and its campaign's record for its players. */
function ToPlayed({
  row,
  ...rest
}: {
  row: PastEntry
  slot?: string
  className?: string
  children: ReactNode
}) {
  return row.role === 'gm' ? (
    <Link
      to="/games/$slug/sessions/$sessionId"
      params={{ slug: row.campaignId, sessionId: row.sessionId }}
      {...rest}
    />
  ) : (
    <Link to="/games/$slug/sessions" params={{ slug: row.campaignId }} hash="past" {...rest} />
  )
}

function Played({ row }: { row: PastEntry }) {
  const session = sessionOf(row.title, row.campaignName)
  return (
    <SessionLine
      startsAt={row.startsAt}
      monthly
      title={
        <>
          <ToTable kind="campaign" id={row.campaignId} className="title-link">
            {row.campaignName}
          </ToTable>
          {row.role === 'gm' ? <span className="gm-word"> GM</span> : null}
        </>
      }
      under={[
        <ToPlayed key="played" row={row}>
          {session ?? 'Session record'}
        </ToPlayed>,
        row.recap ? 'recap written' : null
      ]}
    />
  )
}
