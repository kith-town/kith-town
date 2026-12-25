import type { ReactNode } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useAgenda, useCircles, type AgendaRow as Row } from '../api.ts'
import { AgendaMonth } from '../components/AgendaMonth.tsx'
import { AgendaRow, countedTally, nextOn, silenceIsYes } from '../components/AgendaRow.tsx'
import { dayOf, listed, monthName } from '../format.ts'
import { GhostBox, GhostMain, Ghosts } from '../components/Ghosts.tsx'
import { useTogether } from '../together.ts'
import { Segmented } from '@kithtown/ui/react/segmented'
import { Unloaded } from '../components/Notice.tsx'
import { Counted, SideNav } from '../components/SideNav.tsx'
import { SplitPage } from '../components/SplitPage.tsx'
import type { AgendaSearch } from '../search.ts'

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
        {silence ? (
          <p className="muted">
            {silence}{' '}
            <Link to="/account" hash="can-play">
              Say when you’re away
            </Link>
          </p>
        ) : null}
        {view === 'list' && rows.length ? <SquaresKey rows={rows} /> : null}
        {view === 'month' ? (
          <AgendaMonth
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

/** What each square in the list stands for. */
function SquaresKey({ rows }: { rows: Row[] }) {
  const quiet = rows.some(row => row.state !== 'CANCELLED' && countedTally(row).noReply > 0)
  const kinds = [
    ['in', 'Coming'],
    ['maybe', 'Maybe'],
    ['out', 'Can’t make it'],
    ...(quiet ? [['', 'No answer yet']] : [])
  ]
  return (
    <p className="row muted small gap-16">
      {kinds.map(([kind, label]) => (
        <span key={label} className="row gap-8">
          <span className="squares" aria-hidden="true">
            <span className={kind} />
          </span>
          {label}
        </span>
      ))}
    </p>
  )
}

function ListView({
  rows,
  circleName
}: {
  rows: Row[]
  circleName: (id: string) => string | null
}) {
  const months = new Map<string, Row[]>()
  for (const row of rows) {
    const month = dayOf(row.startsAt).slice(0, 7)
    months.set(month, [...(months.get(month) ?? []), row])
  }
  const next = nextOn(rows).next
  return (
    <>
      {[...months.entries()].map(([month, list]) => (
        <section key={month} className="stack month-group" id={month}>
          <h2 className="label">{monthName(month)}</h2>
          <div className="panel">
            {list.map(row => (
              <AgendaRow
                key={row.sessionId}
                row={row}
                circle={circleName(row.circleId)}
                monthly
                near={row === next}
              />
            ))}
          </div>
        </section>
      ))}
    </>
  )
}
