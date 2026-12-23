import { useState } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useAgenda, useCircles, useMe, type AgendaRow as Row } from '../api.ts'
import { AgendaRow, needsAnswer, silenceIsYes, statusOf } from '../components/AgendaRow.tsx'
import { dayHeading, dayOf, inDays, isoDay, listed, time } from '../format.ts'
import { useTogether } from '../together.ts'
import { signInHref } from '../signin.ts'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { ToTable } from '../components/To.tsx'
import { Button } from '@kithtown/ui/react/button'
import { Month } from '@kithtown/ui/react/month'
import { Segmented } from '@kithtown/ui/react/segmented'

const SCOPES = [
  { value: 'mine', label: 'Your campaigns' },
  { value: 'public', label: 'Everything you can see' }
] as const

const VIEWS = [
  { value: 'list', label: 'List' },
  { value: 'month', label: 'Month' }
] as const

/**
 * What saying nothing means, for the sessions you can answer. In some campaigns
 * it counts as coming and in others it doesn't, so somebody in both is told which.
 */
export function silenceLine(rows: Row[]): string | null {
  const yours = rows.filter(row => row.canAnswer)
  const counted = yours.filter(row => silenceIsYes(row) && row.myIntent !== 'out')
  if (counted.length === 0) return null
  const names = [...new Set(counted.map(row => row.campaignName ?? row.title))]
  const where = yours.some(row => !silenceIsYes(row)) ? `In ${listed(names)} you’re` : 'You’re'
  return `${where} down as coming unless you say you can’t.`
}

/**
 * How far ahead the agenda reads (src/hub/agenda.ts), so the month view does
 * not offer a month that is only unread. The rows' own days widen it either way.
 */
const HORIZON_DAYS = 42

const picked = <T extends string>(event: Event) =>
  (event.currentTarget as HTMLElement & { value: T }).value

export function Agenda() {
  const me = useMe().data
  const signedIn = me?.signedIn === true
  const search = useSearch({ from: '/shell/dashboard/agenda' })
  const navigate = useNavigate({ from: '/agenda' })
  const view = search.view ?? 'list'
  const [scope, setScope] = useState<'mine' | 'public'>('mine')
  const effective = signedIn ? scope : 'public'
  const agenda = useAgenda(effective)
  const circles = useCircles().data ?? []
  const together = useTogether()
  const rows = agenda.data?.rows ?? []
  const silence = silenceLine(rows)
  // A circle is named only once there is more than one to tell apart.
  const circleName = (id: string) =>
    circles.length > 1 ? (circles.find(c => c.id === id)?.name ?? null) : null

  return (
    <main className="page dash-page" style={{ gap: 20 }} {...together}>
      <div className="page-head">
        <h1>Agenda</h1>
        <div className="row stands">
          <Segmented
            label="Show the agenda as"
            options={VIEWS}
            value={view}
            onChange={event => {
              const next = picked<'list' | 'month'>(event)
              void navigate({
                search: prev => (next === 'month' ? { ...prev, view: 'month' as const } : {}),
                replace: true
              })
            }}
          />
          {signedIn ? (
            <Segmented
              label="Which campaigns"
              options={SCOPES}
              value={scope}
              onChange={event => setScope(picked<'mine' | 'public'>(event))}
            />
          ) : me ? (
            <Button variant="primary" href={signInHref()}>
              Sign in to see your campaigns
            </Button>
          ) : null}
        </div>
      </div>

      {agenda.isError ? (
        <div className="notice error">
          <p>{agenda.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {agenda.isSuccess && !agenda.isPlaceholderData && rows.length === 0 && view === 'list' ? (
        <p className="empty">
          {effective === 'mine'
            ? 'Nothing in your campaigns in the next six weeks. Enjoy the quiet.'
            : 'Nothing public in the next six weeks.'}{' '}
          <Link to="/games">See every campaign</Link>
        </p>
      ) : null}
      {silence ? <p className="muted">{silence}</p> : null}
      {view === 'month' ? (
        <MonthView
          rows={rows}
          circleName={circleName}
          month={search.month}
          onMonth={month => void navigate({ search: prev => ({ ...prev, month }), replace: true })}
        />
      ) : (
        <ListView
          rows={rows}
          signedIn={signedIn}
          circleName={circleName}
          loaded={agenda.isSuccess}
        />
      )}
    </main>
  )
}

function ListView({
  rows,
  signedIn,
  circleName,
  loaded
}: {
  rows: Row[]
  signedIn: boolean
  circleName: (id: string) => string | null
  /** The side column waits for the sessions, or they would push it away as they land. */
  loaded: boolean
}) {
  const days = new Map<string, Row[]>()
  for (const row of rows) {
    const day = dayOf(row.startsAt)
    days.set(day, [...(days.get(day) ?? []), row])
  }
  const waiting = rows.filter(needsAnswer)
  return (
    <div className="split">
      <div className="main">
        {[...days.entries()].map(([day, list]) => (
          <section key={day} className="panel">
            <h2 className="panel-head label">
              {dayHeading(day)}, {inDays(list[0]!.startsAt)}
            </h2>
            {list.map(row => (
              <AgendaRow key={row.sessionId} row={row} circle={circleName(row.circleId)} />
            ))}
          </section>
        ))}
      </div>
      {loaded ? (
        <aside>
          {signedIn && waiting.length > 0 ? (
            <section className="panel">
              <h2 className="panel-head label">Needs your answer</h2>
              {waiting.map(row => (
                <div
                  key={row.sessionId}
                  className="panel-row"
                  style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}
                >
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
                  <span className="num muted" style={{ fontSize: 12 }}>
                    {dayHeading(dayOf(row.startsAt))}
                  </span>
                </div>
              ))}
            </section>
          ) : null}
          <section className="panel">
            <h2 className="panel-head label">Reading the squares</h2>
            <div className="panel-body" style={{ gap: 8, fontSize: 13 }}>
              {(
                [
                  ['in', 'In'],
                  ['maybe', 'Maybe'],
                  ['out', 'Out'],
                  ['', 'No reply yet']
                ] as const
              ).map(([kind, label]) => (
                <span key={label} className="row" style={{ gap: 8 }}>
                  <span className="squares" aria-hidden="true">
                    <span className={kind} />
                  </span>
                  {label}
                </span>
              ))}
            </div>
          </section>
        </aside>
      ) : null}
    </div>
  )
}

/** "2026-12" plus `by` months. */
function shiftMonth(month: string, by: number): string {
  const [year, index] = month.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(year, index - 1 + by, 1)).toISOString().slice(0, 7)
}

/**
 * The agenda a month at a time. The agenda reads six weeks ahead, so the
 * months on offer run from this one to the one the horizon ends in: a month
 * past it would look empty when it is only unread.
 */
function MonthView({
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
  const days = rows.map(row => dayOf(row.startsAt).slice(0, 7)).sort()
  const horizon = isoDay(new Date(now.getTime() + HORIZON_DAYS * 86_400_000)).slice(0, 7)
  const first = [today.slice(0, 7), ...days.slice(0, 1)].sort()[0]!
  const last = [horizon, ...days.slice(-1)].sort().at(-1)!
  // The router keeps a search key it did not validate, so a month that is no month is checked here too.
  const real = month !== undefined && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
  const shown = real && month >= first && month <= last ? month : first
  const inMonth = rows.filter(row => dayOf(row.startsAt).startsWith(shown))
  return (
    <section className="stack agenda-month" aria-label="Month">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <Button size="sm" disabled={shown <= first} onClick={() => onMonth(shiftMonth(shown, -1))}>
          Earlier month
        </Button>
        <span className="muted" style={{ fontSize: 13 }}>
          {inMonth.length === 0
            ? 'Nothing this month in the next six weeks.'
            : `${inMonth.length} ${inMonth.length === 1 ? 'session' : 'sessions'}`}
        </span>
        <Button size="sm" disabled={shown >= last} onClick={() => onMonth(shiftMonth(shown, 1))}>
          Later month
        </Button>
      </div>
      <Month month={shown} today={today}>
        {inMonth.map(row => {
          const status = statusOf(row)
          const label = `${time(row.startsAt)} ${row.title}, ${status.label.toLowerCase()}${row.role === 'gm' ? ', you run it' : ''}`
          const words = (
            <>
              <span className="num">{time(row.startsAt)}</span> {row.title}
            </>
          )
          const className = `month-session ${status.tone}${row.role === 'gm' ? ' gm' : ''}`
          return row.campaignId ? (
            <ToTable
              key={row.sessionId}
              slot={dayOf(row.startsAt)}
              kind="campaign"
              id={row.campaignId}
              className={className}
            >
              <span className="visually-hidden">{label}</span>
              <span aria-hidden="true">{words}</span>
            </ToTable>
          ) : (
            <span key={row.sessionId} slot={dayOf(row.startsAt)} className={className}>
              <span className="visually-hidden">{label}</span>
              <span aria-hidden="true">{words}</span>
            </span>
          )
        })}
      </Month>
      {inMonth.length > 0 ? (
        <div className="panel month-list" style={{ flexDirection: 'column' }}>
          {inMonth.map(row => (
            <AgendaRow
              key={row.sessionId}
              row={row}
              circle={circleName(row.circleId)}
              tally={false}
            />
          ))}
        </div>
      ) : null}
    </section>
  )
}
