import { sendView } from './views.ts'
import {
  Navigate,
  Outlet,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  useRouterState
} from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { noteCameFrom } from './came-from.ts'
import { useRouteTitle } from './title.ts'
import { showTimesIn } from './zone.ts'
import { CampaignStop } from './components/CampaignStop.tsx'
import { Header } from './components/Header.tsx'
import { SkipLink } from './components/SkipLink.tsx'
import { SiteFooter } from './components/SiteFooter.tsx'
import { Unreached, unreached } from './components/Unreached.tsx'
import { Home } from './pages/Home.tsx'
import { Games } from './pages/Games.tsx'
import { GameHome } from './pages/GameHome.tsx'
import { Join } from './pages/Join.tsx'
import { Invite } from './pages/Invite.tsx'
import { Feedback } from './pages/Feedback.tsx'
import { Agenda } from './pages/Agenda.tsx'
import { Account } from './pages/Account.tsx'
import { Landing } from './pages/Landing.tsx'
import { useMe } from './api.ts'
import { Table } from './pages/Table.tsx'
import { CirclePublic } from './pages/CirclePublic.tsx'
import { Front as PublicFront } from './pages/Front.tsx'
import { People } from './pages/People.tsx'
import { RemindersTab } from './pages/RemindersTab.tsx'
import { SurveysTab } from './pages/SurveysTab.tsx'
import { SurveyPage } from './pages/SurveyPage.tsx'
import { GameKnowledgePage, TableKnowledgePage } from './pages/KnowledgePage.tsx'
import { Broken, NotFoundPage } from './pages/NotFound.tsx'
import { Privacy } from './pages/Privacy.tsx'
import { HowToTopicPage, HowToUse } from './pages/HowToUse.tsx'
import { WhatsNew } from './pages/WhatsNew.tsx'
import { About } from './pages/About.tsx'
import { Conduct } from './pages/Conduct.tsx'
import { Dashboard } from './components/Dashboard.tsx'
import { Inbox } from './pages/Inbox.tsx'
import { Tables } from './pages/Tables.tsx'
import { CircleGamesTab } from './pages/CirclePage.tsx'
import { SessionTab } from './pages/SessionTab.tsx'
import { CircleChangesTab, CircleSettingsTab, CircleSignupsTab } from './pages/CircleAdmin.tsx'
import { TableFrame, TablePage } from './pages/TablePage.tsx'
import { TableSessions } from './pages/TableSessions.tsx'
import { CampaignTab } from './pages/CampaignTab.tsx'
import { RosterTab } from './pages/RosterTab.tsx'
import { RecordTab } from './pages/RecordTab.tsx'
import { farewell } from './farewell.ts'
import { signInHref } from './signin.ts'
import { SignInPage } from './pages/SignIn.tsx'
import { SignedIn } from './pages/SignedIn.tsx'

/**
 * Every page here wears the site header, and every one of them is for people
 * who have signed in. Signed out, the only pages are the front page, the
 * slideshow, a circle's public page and each game's own page, as somebody not
 * on it sees it. A page under a game goes to the game's own, the list of games
 * to the front page, and anything else asks them to sign in and comes back to it.
 */
function Shell() {
  const me = useMe()
  // Not known is not signed out: it keeps the address.
  if (!me.data) return <Unreached me={me} />
  if (!me.data.signedIn) return <PublicOnly />
  return (
    <>
      <Header />
      <Outlet />
    </>
  )
}

function PublicOnly() {
  // Read once: while the redirect below is under way the router's location is
  // already the target, and reading it again would send it on to "/".
  const [path] = useState(() => window.location.pathname)
  const game = path.match(/^\/(?:games|table\/campaign)\/([^/]+)/)
  if (game)
    return <Navigate to="/games/$slug" params={{ slug: decodeURIComponent(game[1]!) }} replace />
  // Deleting one's data signs out on the spot: the front page says goodbye.
  if (/^\/(?:games|find)\/?$/.test(path) || farewell() !== null) return <Navigate to="/" replace />
  return <AskToSignIn />
}

/** A page for people who have signed in, opened signed out: sign in, then back to it. */
function AskToSignIn() {
  useEffect(() => window.location.replace(signInHref()), [])
  return <main className="page" aria-busy="true" />
}

/** Every page, then the site footer under it. Until Kith knows who is looking, a page that wears the header has the footer's bar with no links yet. */
function Root() {
  const me = useMe()
  // The front page and everything in the shell. The slideshow and a game's own page have no footer to hold a place for.
  const framed = useRouterState({
    select: state => state.matches.some(m => m.routeId === '/' || m.routeId.startsWith('/shell'))
  })
  showTimesIn(me.data?.signedIn ? me.data.timezone : null)
  useRouteTitle(
    useRouterState({
      select: state => state.matches.at(-1)?.staticData.title
    })
  )
  return (
    <>
      <SkipLink />
      {me.data?.signedIn ? <CampaignStop /> : null}
      <Outlet />
      {me.data || unreached(me) ? (
        <SiteFooter signedIn={me.data?.signedIn === true} />
      ) : framed ? (
        <SiteFooter signedIn={false} waiting />
      ) : null}
    </>
  )
}

const rootRoute = createRootRoute({
  component: Root,
  notFoundComponent: NotFoundPage,
  errorComponent: Broken
})
const shell = createRoute({ getParentRoute: () => rootRoute, id: 'shell', component: Shell })

/**
 * The front page. Signed out, it says what Kith is and starts a circle (the
 * slideshow of Kith's own games is at /slideshow). Signed in, it is the usual
 * home with the site header.
 */
function Front() {
  const me = useMe()
  if (!me.data) return <Unreached me={me} />
  if (!me.data.signedIn) return <PublicFront />
  return (
    <>
      <Header />
      <Home />
    </>
  )
}

const home = createRoute({ getParentRoute: () => rootRoute, path: '/', component: Front })
/** There is no searching for a game any more: the games are the hub. Old links land there. */
const find = createRoute({
  getParentRoute: () => shell,
  path: '/find',
  beforeLoad: () => {
    throw redirect({ to: '/games', replace: true })
  }
})
const games = createRoute({
  getParentRoute: () => shell,
  path: '/games',
  component: Games,
  validateSearch: (search: Record<string, unknown>): { gone?: true } =>
    search.gone === true ? { gone: true } : {},
  staticData: { title: 'Campaigns' }
})
/** A home base is full screen at the top, so it brings its own header. */
const gameHome = createRoute({
  getParentRoute: () => rootRoute,
  path: '/games/$slug',
  component: GameHome
})

/** A new page arrives with the title typed on the home base. */
const titleSearch = (search: Record<string, unknown>): { title?: string } =>
  typeof search.title === 'string' ? { title: search.title } : {}

const gamePage = createRoute({
  getParentRoute: () => shell,
  path: '/games/$slug/$page',
  component: GameKnowledgePage,
  validateSearch: titleSearch
})
/** The signed-in frame: the dashboard's pages, side by side under the site header. */
const dashboard = createRoute({
  getParentRoute: () => shell,
  id: 'dashboard',
  component: Dashboard
})
const inbox = createRoute({
  getParentRoute: () => dashboard,
  path: '/inbox',
  component: Inbox,
  staticData: { title: 'Inbox' }
})

/** The agenda as a list or a month; `month` is YYYY-MM. Anything else reads as the list. */
export interface AgendaSearch {
  view?: 'list' | 'month'
  month?: string
}
const agendaSearch = (search: Record<string, unknown>): AgendaSearch => ({
  ...(search.view === 'month' ? { view: 'month' as const } : {}),
  ...(typeof search.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(search.month)
    ? { month: search.month }
    : {})
})
const agenda = createRoute({
  getParentRoute: () => dashboard,
  path: '/agenda',
  component: Agenda,
  staticData: { title: 'Agenda' },
  validateSearch: agendaSearch
})
/** The circle a new campaign goes in; `new`, a new circle first; `connect`, a server link that ran out. */
export interface TablesSearch {
  circle?: string
  new?: true
  connect?: 'expired'
}
const tablesSearch = (search: Record<string, unknown>): TablesSearch => ({
  ...(typeof search.circle === 'string' || typeof search.circle === 'number'
    ? { circle: String(search.circle) }
    : {}),
  ...('new' in search ? { new: true as const } : {}),
  ...(search.connect === 'expired' ? { connect: 'expired' as const } : {})
})
/** The tables you run, and each one's tabs: what its page says first. */
const tables = createRoute({
  getParentRoute: () => dashboard,
  path: '/tables',
  component: Tables,
  staticData: { title: 'Campaigns' },
  validateSearch: tablesSearch
})
/** Everybody at the tables you run. */
const people = createRoute({
  getParentRoute: () => dashboard,
  path: '/people',
  component: People,
  staticData: { title: 'People' }
})
/** A campaign you run: its head and tabs stay on the page while its tabs change under them. */
const campaign = createRoute({
  getParentRoute: () => dashboard,
  id: 'campaign',
  component: TableFrame
})
const tableSessions = createRoute({
  getParentRoute: () => campaign,
  path: '/tables/$id',
  component: TableSessions,
  staticData: { title: 'Campaign' }
})
const tablePage = createRoute({
  getParentRoute: () => campaign,
  path: '/tables/$id/page',
  component: TablePage,
  staticData: { title: 'Campaign' }
})
const campaignTab = createRoute({
  getParentRoute: () => campaign,
  path: '/tables/$id/campaign',
  component: CampaignTab,
  staticData: { title: 'Campaign' }
})
const rosterTab = createRoute({
  getParentRoute: () => campaign,
  path: '/tables/$id/roster',
  component: RosterTab,
  staticData: { title: 'Campaign' }
})
const recordTab = createRoute({
  getParentRoute: () => campaign,
  path: '/tables/$id/record',
  component: RecordTab,
  staticData: { title: 'Campaign' }
})
const remindersTab = createRoute({
  getParentRoute: () => campaign,
  path: '/tables/$id/reminders',
  component: RemindersTab,
  staticData: { title: 'Campaign' }
})
const surveysTab = createRoute({
  getParentRoute: () => campaign,
  path: '/tables/$id/surveys',
  component: SurveysTab,
  staticData: { title: 'Campaign' }
})
/** A survey your GM sent you, from the Inbox or the DM. */
const survey = createRoute({
  getParentRoute: () => dashboard,
  path: '/surveys/$id',
  component: SurveyPage,
  staticData: { title: 'Survey' }
})
const sessionTab = createRoute({
  getParentRoute: () => campaign,
  path: '/tables/$id/sessions/$sessionId',
  component: SessionTab,
  staticData: { title: 'Campaign' }
})
/** Circles had a tab of their own: its old addresses open Campaigns, and a circle's its settings. */
const circles = createRoute({
  getParentRoute: () => dashboard,
  path: '/circles',
  validateSearch: tablesSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/tables', search, replace: true })
  }
})
const circlePage = createRoute({
  getParentRoute: () => dashboard,
  path: '/circles/$id',
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/circles/$id/settings', params, replace: true })
  }
})
const circleGames = createRoute({
  getParentRoute: () => dashboard,
  path: '/circles/$id/games',
  component: CircleGamesTab,
  staticData: { title: 'Circle' }
})
const circleSettings = createRoute({
  getParentRoute: () => dashboard,
  path: '/circles/$id/settings',
  component: CircleSettingsTab,
  staticData: { title: 'Circle' }
})
const circleChanges = createRoute({
  getParentRoute: () => dashboard,
  path: '/circles/$id/changes',
  component: CircleChangesTab,
  staticData: { title: 'Circle' }
})
const circleSignups = createRoute({
  getParentRoute: () => dashboard,
  path: '/circles/$id/signups',
  component: CircleSignupsTab,
  staticData: { title: 'Circle' }
})
const coc = createRoute({
  getParentRoute: () => shell,
  path: '/coc',
  component: Conduct,
  staticData: { title: 'Code of conduct' }
})
/** What's new: Kith's changes, a day at a time. */
const whatsNew = createRoute({
  getParentRoute: () => shell,
  path: '/changelog',
  component: WhatsNew,
  staticData: { title: 'What’s new' }
})
/** The page's first address, kept for links already shared. */
const rules = createRoute({
  getParentRoute: () => shell,
  path: '/rules',
  beforeLoad: () => {
    throw redirect({ to: '/coc', replace: true })
  }
})
/** Your account. `/profile` was its address before the dashboard: it still answers. */
const account = createRoute({
  getParentRoute: () => dashboard,
  path: '/account',
  component: Account,
  staticData: { title: 'Your account' }
})
const profile = createRoute({
  getParentRoute: () => shell,
  path: '/profile',
  beforeLoad: () => {
    throw redirect({ to: '/account', replace: true })
  }
})
const table = createRoute({
  getParentRoute: () => shell,
  path: '/table/$kind/$id',
  component: Table
})
const knowledge = createRoute({
  getParentRoute: () => shell,
  path: '/table/$kind/$id/$slug',
  component: TableKnowledgePage,
  validateSearch: titleSearch
})

/** The slideshow of Kith's own games, for anyone; signed in, the header links here. */
const slideshow = createRoute({
  getParentRoute: () => rootRoute,
  path: '/slideshow',
  component: Landing,
  staticData: { title: 'Slideshow' }
})

/**
 * About: who makes Kith.town, Jrvs's shared bio. Open to everyone, so it is
 * outside the shell (which sends a signed-out visitor to the front page).
 */
const aboutPage = createRoute({
  getParentRoute: () => rootRoute,
  path: '/about',
  component: About,
  staticData: { title: 'About' }
})

/** Privacy, open to everyone like About; Discord's listing and the bot's messages link to it. */
const privacyPage = createRoute({
  getParentRoute: () => rootRoute,
  path: '/privacy',
  component: Privacy,
  staticData: { title: 'Privacy' }
})

/** How to use Kith.town, open to everyone like About: its topics, and each one's page. */
const howToUse = createRoute({
  getParentRoute: () => rootRoute,
  path: '/how-to-use',
  component: HowToUse,
  staticData: { title: 'How to use' }
})

const howToTopicPage = createRoute({
  getParentRoute: () => rootRoute,
  path: '/how-to-use/$topic',
  component: HowToTopicPage,
  staticData: { title: 'How to use' }
})

/** Suggest or report: open to everyone, and asks a signed-out reader to sign in there. */
const feedbackPage = createRoute({
  getParentRoute: () => rootRoute,
  path: '/feedback',
  component: Feedback,
  staticData: { title: 'Suggest or report' }
})

/** A circle's public page: anybody may read it, signed in or not, so it is outside the shell. */
const circlePublic = createRoute({
  getParentRoute: () => rootRoute,
  path: '/c/$slug',
  component: CirclePublic,
  staticData: { title: 'Circle' }
})
/**
 * A join link used to open a separate splash page. There is no splash now: a
 * game's join link is just its page, so links already shared in Discord land
 * there.
 */
const join = createRoute({
  getParentRoute: () => rootRoute,
  path: '/join/$kind/$id',
  component: Join
})

/** A table's invite link: anybody may open it, so it is outside the shell; joining needs sign-in. */
const invite = createRoute({
  getParentRoute: () => rootRoute,
  path: '/invite/$code',
  component: Invite,
  staticData: { title: 'Join a campaign' }
})

/**
 * The sign-in pages, open to everyone: sign in, create an account, forgot and
 * reset password, confirm an email. The emails link to the last two.
 */
const signInPages = (
  [
    ['/sign-in', 'sign-in', 'Sign in'],
    ['/sign-up', 'sign-up', 'Create account'],
    ['/forgot-password', 'forgot', 'Forgot password'],
    ['/reset-password', 'reset', 'Reset password'],
    ['/verify-email', 'verify', 'Confirm your email']
  ] as const
).map(([path, view, title]) =>
  createRoute({
    getParentRoute: () => rootRoute,
    path,
    component: () => <SignInPage view={view} />,
    staticData: { title }
  })
)

/** An account made with email or Google: who it is, sign out, delete it. */
const signedIn = createRoute({
  getParentRoute: () => rootRoute,
  path: '/signed-in',
  component: SignedIn,
  staticData: { title: 'Your sign-in' }
})

const routeTree = rootRoute.addChildren([
  shell.addChildren([
    find,
    games,
    gamePage,
    dashboard.addChildren([
      inbox,
      agenda,
      tables,
      people,
      campaign.addChildren([
        tableSessions,
        tablePage,
        campaignTab,
        rosterTab,
        recordTab,
        remindersTab,
        surveysTab,
        sessionTab
      ]),
      survey,
      circles,
      circlePage,
      circleSettings,
      circleGames,
      circleChanges,
      circleSignups,
      account
    ]),
    coc,
    whatsNew,
    rules,
    profile,
    table,
    knowledge
  ]),
  home,
  slideshow,
  gameHome,
  circlePublic,
  aboutPage,
  privacyPage,
  howToUse,
  howToTopicPage,
  feedbackPage,
  join,
  invite,
  signedIn,
  ...signInPages
])

export const router = createRouter({ routeTree, defaultPreload: 'intent' })

router.subscribe('onResolved', ({ fromLocation, toLocation }) => {
  noteCameFrom(fromLocation?.pathname)
  sendView(toLocation.pathname)
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
  /** What a page is called in the tab (title.ts). */
  interface StaticDataRouteOption {
    title?: string
  }
}
