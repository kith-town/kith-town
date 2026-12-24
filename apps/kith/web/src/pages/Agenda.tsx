import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useAgenda, useCircles, type AgendaRow as Row } from '../api.ts'
import { AgendaRow, silenceIsYes, statusOf } from '../components/AgendaRow.tsx'
import { dayHeading, dayOf, inDays, isoDay, listed, time } from '../format.ts'
import { GhostBox, GhostMain, Ghosts } from '../components/Ghosts.tsx'
import { useTogether } from '../together.ts'
import { ToTable } from '../components/To.tsx'
import { Button } from '@kithtown/ui/react/button'
import { Month } from '@kithtown/ui/react/month'
import { Segmented } from '@kithtown/ui/react/segmented'
import { Unloaded } from '../components/Notice.tsx'
import { Counted, SideNav } from '../components/SideNav.tsx'
import { SplitPage } from '../components/SplitPage.tsx'
import type { AgendaSearch } from '../router.tsx'

const SCOPES = [
  { all: false, label: 'Your campaigns' },
  { all: true, label: 'Everything you can see' }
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
  const search = useSearch({ from: '/shell/agenda' })
  const navigate = useNavigate({ from: '/agenda' })
  const view = search.view ?? 'list'
  const scope = search.all ? 'public' : 'mine'
  const agenda = useAgenda(scope)
  const circles = useCircles().data ?? []
  const together = useTogether(scope)
  const rows = agenda.data?.rows ?? []
  const silence = silenceLine(rows)
  // A circle is named only once there is more than one to tell apart.
  const circleName = (id: string) =>
    circles.length > 1 ? (circles.find(c => c.id === id)?.name ?? null) : null

  return (
    <AgendaFrame rows={rows}>
      <div className="stack halves-main" {...together}>
        <Ghosts when={together} />
        <div className="row st-stands">
          <Segmented
            label="Show the agenda as"
            options={VIEWS}
            value={view}
            onChange={event => {
              const next = picked<'list' | 'month'>(event)
              void navigate({
                search: ({ view: _, month: __, ...prev }) =>
                  next === 'month' ? { ...prev, view: 'month' as const } : prev,
                replace: true
              })
            }}
          />
        </div>

        <Unloaded what="Your agenda" query={agenda} />
        {agenda.isSuccess && !agenda.isPlaceholderData && rows.length === 0 && view === 'list' ? (
          <p className="empty">
            {scope === 'mine'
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
            onMonth={month =>
              void navigate({ search: prev => ({ ...prev, month }), replace: true })
            }
          />
        ) : (
          <ListView rows={rows} circleName={circleName} />
        )}
      </div>
    </AgendaFrame>
  )
}

/** Its name, and beside it whose sessions it shows and the months they are in. */
function AgendaFrame({ rows, children }: { rows: Row[]; children: ReactNode }) {
  const search = useSearch({ strict: false }) as AgendaSearch
  const months = [...new Set(rows.map(row => dayOf(row.startsAt).slice(0, 7)))]
  const inMonth = (month: string) =>
    rows.filter(row => dayOf(row.startsAt).startsWith(month)).length
  return (
    <SplitPage
      name="Agenda"
      sideLabel="Which sessions"
      side={
        <SideNav label="Which sessions">
          <div>
            <h2>Show</h2>
            {SCOPES.map(({ all, label }) => (
              <Link
                key={label}
                to="/agenda"
                search={({ all: _, ...prev }) => (all ? { ...prev, all } : prev)}
                replace
                resetScroll={false}
                activeOptions={{ exact: true }}
                {...((search.all === true) === all ? { 'aria-current': 'page' as const } : {})}
              >
                {label}
              </Link>
            ))}
          </div>
          {months.length > 1 ? (
            <div>
              <h2>Jump to</h2>
              {months.map(month =>
                search.view === 'month' ? (
                  <Link
                    key={month}
                    to="/agenda"
                    search={prev => ({ ...prev, month })}
                    replace
                    resetScroll={false}
                    activeOptions={{ exact: true }}
                    {...(search.month === month ? { 'aria-current': 'location' as const } : {})}
                  >
                    <Counted count={inMonth(month)}>{monthName(month)}</Counted>
                  </Link>
                ) : (
                  <a key={month} href={`#${month}`}>
                    <Counted count={inMonth(month)}>{monthName(month)}</Counted>
                  </a>
                )
              )}
            </div>
          ) : null}
        </SideNav>
      }
    >
      {children}
    </SplitPage>
  )
}

/** "December", of "2026-12": the agenda reads six weeks ahead, so no two share a name. */
const monthName = (month: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(
    new Date(`${month}-01T12:00:00Z`)
  )

/** The agenda before its answers. */
export const AgendaBlank = () => (
  <AgendaFrame rows={[]}>
    <GhostMain>
      <div className="row st-stands">
        <GhostBox width={116} className="as-switch" />
      </div>
    </GhostMain>
  </AgendaFrame>
)

function ListView({
  rows,
  circleName
}: {
  rows: Row[]
  circleName: (id: string) => string | null
}) {
  const days = new Map<string, Row[]>()
  for (const row of rows) {
    const day = dayOf(row.startsAt)
    days.set(day, [...(days.get(day) ?? []), row])
  }
  return (
    <>
      {[...days.entries()].map(([day, list], i, all) => (
        <section
          key={day}
          className="panel"
          // The first of its month, for the side's way there.
          id={all[i - 1]?.[0].startsWith(day.slice(0, 7)) ? undefined : day.slice(0, 7)}
        >
          <h2 className="panel-head label">
            {dayHeading(day)}, {inDays(list[0]!.startsAt)}
          </h2>
          {list.map(row => (
            <AgendaRow key={row.sessionId} row={row} circle={circleName(row.circleId)} />
          ))}
        </section>
      ))}
      {rows.length ? (
        <p className="row muted" style={{ gap: '6px 18px', fontSize: 13 }}>
          Reading the squares:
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
        </p>
      ) : null}
    </>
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
  const [day, setDay] = useState<string>()
  // A day pressed in another month is no longer the one shown.
  const pickedDay = day?.startsWith(shown) ? day : undefined
  const inList = pickedDay ? inMonth.filter(row => dayOf(row.startsAt) === pickedDay) : inMonth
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
      <Month
        month={shown}
        today={today}
        picked={pickedDay}
        onStPick={event => setDay(event.detail.date === pickedDay ? undefined : event.detail.date)}
      >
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
        <div className="panel month-list" style={{ flexDirection: 'column' }} aria-live="polite">
          {inList.length === 0 ? <p className="empty">Nothing on this day.</p> : null}
          {inList.map(row => (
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
