import { Link, Outlet, useRouterState } from '@tanstack/react-router'
import { useAgenda, useMe, useMyTables } from '../api.ts'
import { comingDay } from '../format.ts'
import { useInbox, waitingIn } from '../inbox.ts'
import { useCirclesIRun } from '../pages/CirclePage.tsx'
import { useHeldWhile } from '../together.ts'
import { CalledOff, needsAnswer, nextOn } from './AgendaRow.tsx'
import { LinkRow } from './LinkRow.tsx'
import { NextUp } from './NextSession.tsx'
import { SplitPage } from './SplitPage.tsx'
import { ToTable } from './To.tsx'

/**
 * The signed-in frame: the dashboard's own pages side by side with what they
 * are. Inbox is what waits on you; Agenda is what is coming; Campaigns is where
 * you make one and change those you run, with its circle's settings behind it;
 * People, once you run one, is who sits at them. The split view (`SplitPage`), with the pages as
 * its tabs: what is next for you stays beside each, and each has its own h1, unseen where its tab
 * already says it.
 */
export function Dashboard() {
  const inbox = useInbox()
  const waiting = waitingIn(inbox.data?.items ?? [])
  // Until the lists arrive the menu is drawn from the session, which the page has already waited for, so it never gains a link late.
  const me = useMe().data
  const session = me?.signedIn ? me : undefined
  const tables = useMyTables().data
  const runsATable = tables ? tables.length > 0 : session?.runsTable === true
  const { circles, loaded } = useCirclesIRun()
  const circlesRun = loaded ? circles.length : (session?.circlesRun ?? 0)
  const inCampaign = useRouterState({
    select: state => state.matches.some(m => m.routeId === '/shell/dashboard/campaign')
  })
  const inCircle = useRouterState({
    select: state => state.location.pathname.startsWith('/circles/')
  })
  // A campaign's and a circle's own tabs take this list's place; their heads link back to Campaigns.
  if (inCampaign || inCircle) return <Outlet />
  return (
    <SplitPage
      name="Dashboard"
      titled
      sideLabel="What is next"
      side={<DashboardSide />}
      tabs={
        <LinkRow aria-label="Dashboard" className="table-tabs">
          <Link to="/inbox" activeProps={{ 'aria-current': 'page' }}>
            Inbox
            <InboxCount waiting={waiting} />
          </Link>
          <Link to="/agenda" activeProps={{ 'aria-current': 'page' }}>
            Agenda
          </Link>
          {/* Anybody may start one (open sign-up), so the tab is always there. */}
          <Link to="/tables" activeProps={{ 'aria-current': 'page' }}>
            {runsATable || circlesRun ? 'Campaigns you run' : 'Run a campaign'}
          </Link>
          {runsATable ? (
            <Link to="/people" activeProps={{ 'aria-current': 'page' }}>
              People
            </Link>
          ) : null}
          <Link to="/account" activeProps={{ 'aria-current': 'page' }}>
            Your account
          </Link>
        </LinkRow>
      }
    >
      <Outlet />
    </SplitPage>
  )
}

/** Your next session and what needs your answer, beside every page of the dashboard. */
function DashboardSide() {
  const agenda = useAgenda('mine')
  const held = useHeldWhile(agenda.isLoading)
  if (held['data-waiting'] === 'held') return <div {...held} />
  const rows = agenda.data?.rows ?? []
  const { next, off } = nextOn(rows)
  const asked = rows.filter(row => needsAnswer(row) && row !== next)
  return (
    <>
      <CalledOff off={off} last={!next} named />
      {next ? (
        <NextUp key={next.sessionId} row={next} />
      ) : (
        <section className="side-box">
          <h2>Next session</h2>
          <p className="muted">
            {agenda.data
              ? 'Nothing on the calendar.'
              : agenda.isError
                ? 'Kith.town couldn’t load it just now.'
                : 'Loading…'}
          </p>
        </section>
      )}
      {asked.length ? (
        // On a phone the pages under the tabs have these.
        <section className="side-box beside-only">
          <h2>Needs your answer</h2>
          <ul className="side-list">
            {asked.slice(0, 5).map(row => (
              <li key={row.sessionId}>
                {row.campaignId ? (
                  <ToTable kind="campaign" id={row.campaignId} className="title-link">
                    {row.title}
                  </ToTable>
                ) : (
                  <span>{row.title}</span>
                )}
                <span className="muted">{comingDay(row.startsAt)}</span>
              </li>
            ))}
          </ul>
          {asked.length > 5 ? (
            <Link to="/agenda" className="side-more">
              {asked.length - 5} more in your agenda
            </Link>
          ) : null}
        </section>
      ) : null}
    </>
  )
}

/** The inbox count beside the header's dashboard link, so what waits shows from any page. */
export function InboxCount({ waiting }: { waiting: number }) {
  return waiting > 0 ? (
    <span className="dash-count num">
      <span aria-hidden="true">{waiting}</span>
      <span className="visually-hidden">{waiting} waiting</span>
    </span>
  ) : null
}
