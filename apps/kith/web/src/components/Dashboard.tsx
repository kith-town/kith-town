import { Link, Outlet, useRouterState } from '@tanstack/react-router'
import { useMe, useMyTables } from '../api.ts'
import { useInbox, waitingIn } from '../inbox.ts'
import { useCirclesIRun } from '../pages/CirclePage.tsx'
import { LinkRow } from './LinkRow.tsx'

/**
 * The signed-in frame: the dashboard's own pages side by side with what they
 * are. Inbox is what waits on you; Agenda is what is coming; Campaigns is where
 * you make one and change those you run, with its circle's settings behind it;
 * People, once you run one, is who sits at them. The frame sits
 * under the site header, so the rest of Kith is still one click away, and it
 * is only as tall as its page: a short page keeps the footer on screen.
 * On a phone, a campaign's own tabs take this list's place (styles.css); its
 * head links back to Campaigns.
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
  return (
    <div className={inCampaign ? 'dash in-campaign' : 'dash'}>
      <LinkRow aria-label="Dashboard" className="dash-nav">
        <Link to="/inbox" activeProps={{ 'aria-current': 'page' }}>
          Inbox
          <InboxCount waiting={waiting} />
        </Link>
        <Link to="/agenda" activeProps={{ 'aria-current': 'page' }}>
          Agenda
        </Link>
        {/* Anybody may start one (open sign-up), so the tab is always there. A circle's settings are part of it. */}
        <Link
          to="/tables"
          activeProps={{ 'aria-current': 'page' }}
          {...(inCircle ? { 'aria-current': 'page' as const } : {})}
        >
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
      <Outlet />
    </div>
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
