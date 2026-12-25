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
import { arrived, firstPage, useRouteTitle } from './title.ts'
import { showTimesIn } from './zone.ts'
import { CampaignStop } from './components/CampaignStop.tsx'
import { Header } from './components/Header.tsx'
import { SkipLink } from './components/SkipLink.tsx'
import { AfloatStrip } from './components/Afloat.tsx'
import { Offline } from '@kithtown/ui/react/offline'
import { SiteFooter } from './components/SiteFooter.tsx'
import { Unreached, unreached } from './components/Unreached.tsx'
import { Home } from './pages/Home.tsx'
import { Games } from './pages/Games.tsx'
import { CampaignFrame } from './pages/Campaign.tsx'
import { Moved } from './pages/Moved.tsx'
import { Overview } from './pages/Overview.tsx'
import { PartyTab } from './pages/PartyTab.tsx'
import { SessionsTab } from './pages/SessionsTab.tsx'
import { SettingsTab } from './pages/SettingsTab.tsx'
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
import { SurveysTab } from './pages/SurveysTab.tsx'
import { SurveyPage } from './pages/SurveyPage.tsx'
import { SurveyResults } from './pages/SurveyResults.tsx'
import { GameKnowledgePage, TableKnowledgePage } from './pages/KnowledgePage.tsx'
import { Broken, NotFoundPage } from './pages/NotFound.tsx'
import { Privacy } from './pages/Privacy.tsx'
import { HowToTopicPage, HowToUse } from './pages/HowToUse.tsx'
import { WhatsNew } from './pages/WhatsNew.tsx'
import { About } from './pages/About.tsx'
import { Conduct } from './pages/Conduct.tsx'
import { Inbox } from './pages/Inbox.tsx'
import { CircleGamesTab } from './pages/CirclePage.tsx'
import { SafetyTab } from './pages/SafetyTab.tsx'
import { SessionTab } from './pages/SessionTab.tsx'
import { CircleChangesTab, CircleSettingsTab, CircleSignupsTab } from './pages/CircleAdmin.tsx'
import { farewell } from './farewell.ts'
import { signInHref } from './signin.ts'
import { SignInPage } from './pages/SignIn.tsx'
import { SignedIn } from './pages/SignedIn.tsx'

/** The pages anybody may open, which show somebody signed out what is theirs to see. */
const OPEN: readonly string[] = [
  '/shell/',
  '/shell/games/$slug/',
  '/shell/games/$slug/party',
  '/shell/games/$slug/sessions'
]

/**
 * Every page here wears the site header, and is for people who have signed in. Signed out, the
 * only ones are the front page and each campaign's own, as somebody not in it sees it (`OPEN`),
 * which bring a header of their own. A page under a campaign goes to the campaign's own, the list
 * of campaigns to the front page, and anything else asks them to sign in and comes back to it.
 */
function Shell() {
  const me = useMe()
  // The page that is drawn, not the address: that changes first, with the last page still up.
  const route = useRouterState({ select: state => state.matches.at(-1)?.routeId ?? '' })
  const path = useRouterState({ select: state => state.matches.at(-1)?.pathname ?? '' })
  // A GM looking at their campaign as a stranger sees all of a stranger's page.
  const poster = useRouterState({
    select: state =>
      state.matches.some(m => m.routeId === '/shell/games/$slug' && m.search.as === 'stranger')
  })
  // Not known is not signed out: it keeps the address.
  if (!me.data) return <Unreached me={me} />
  if (!me.data.signedIn) return OPEN.includes(route) ? <Outlet /> : <PublicOnly key={path} />
  return (
    <>
      {poster ? null : <Header coal />}
      <Outlet />
    </>
  )
}

function PublicOnly() {
  // Read once: while the redirect below is under way the router's location is
  // already the target, and reading it again would send it on to "/".
  const [[path, search]] = useState((): [string, string] => [
    window.location.pathname,
    window.location.search
  ])
  // What only its GM opens is asked for by its GM: they sign in and are back at it.
  const gms = /^\/games\/[^/]+\/(?:surveys(?:\/[^/]+)?|settings|sessions\/[^/]+)\/?$/.test(path)
  const game = gms ? null : path.match(/^\/(?:games|table\/campaign)\/([^/]+)/)
  if (game)
    return <Navigate to="/games/$slug" params={{ slug: decodeURIComponent(game[1]!) }} replace />
  // So is the list of those you run.
  const run = new URLSearchParams(search).get('show') === 'run' && farewell() === null
  if (run) return <AskToSignIn />
  // Deleting one's data signs out on the spot: the front page says goodbye.
  if (/^\/(?:games|find)\/?$/.test(path) || farewell() !== null) return <Navigate to="/" replace />
  return <AskToSignIn />
}

/** A page for people who have signed in, opened signed out: sign in, then back to it. */
function AskToSignIn() {
  useEffect(() => window.location.replace(signInHref()), [])
  return <main className="page" aria-busy="true" />
}

/** Every page, then the site footer under it, unseen until Kith knows who is looking. */
function Root() {
  const me = useMe()
  showTimesIn(me.data?.signedIn ? me.data.timezone : null)
  useRouteTitle(
    useRouterState({
      select: state => state.matches.at(-1)?.staticData.title
    })
  )
  return (
    <>
      <SkipLink />
      <Offline>
        You’re offline. What’s on screen may be old, and nothing you change will save.
      </Offline>
      {me.data?.signedIn ? <CampaignStop /> : null}
      <Outlet />
      <AfloatStrip />
      <SiteFooter signedIn={me.data?.signedIn === true} waiting={!me.data && !unreached(me)} />
    </>
  )
}

const rootRoute = createRootRoute({
  component: Root,
  notFoundComponent: NotFoundPage,
  errorComponent: Broken
})
const shell = createRoute({ getParentRoute: () => rootRoute, id: 'shell', component: Shell })

/** The front page. Signed out, it says what Kith.town is. Signed in, it is their Home. */
const Front = () => (useMe().data?.signedIn ? <Home /> : <PublicFront />)

const home = createRoute({ getParentRoute: () => shell, path: '/', component: Front })
/** There is no searching for a game any more: the games are the hub. Old links land there. */
const find = createRoute({
  getParentRoute: () => shell,
  path: '/find',
  beforeLoad: () => {
    throw redirect({ to: '/games', replace: true })
  }
})
/** The lists on Campaigns. */
export type Show = 'yours' | 'run' | 'others' | 'concluded'
const SHOWS: readonly unknown[] = ['yours', 'run', 'others', 'concluded'] satisfies Show[]

/**
 * Which campaigns, and what brought somebody there: `gone`, a page that isn't there for them. For
 * those you run, the circle a new one goes in; `new`, a new circle first; `connect`, a server link
 * that ran out.
 */
export interface GamesSearch {
  show?: Show
  gone?: true
  circle?: string
  new?: true
  connect?: 'expired'
}
const runSearch = (search: Record<string, unknown>): Omit<GamesSearch, 'show' | 'gone'> => ({
  ...(typeof search.circle === 'string' || typeof search.circle === 'number'
    ? { circle: String(search.circle) }
    : {}),
  ...('new' in search ? { new: true as const } : {}),
  ...(search.connect === 'expired' ? { connect: 'expired' as const } : {})
})
const games = createRoute({
  getParentRoute: () => shell,
  path: '/games',
  component: Games,
  validateSearch: (search: Record<string, unknown>): GamesSearch => ({
    ...(SHOWS.includes(search.show) ? { show: search.show as Show } : {}),
    ...(search.gone === true ? { gone: true } : {}),
    ...runSearch(search)
  }),
  staticData: { title: 'Campaigns' }
})

/** A campaign: its head and tabs stay on the page while its tabs change under them. */
const campaign = createRoute({
  getParentRoute: () => shell,
  path: '/games/$slug',
  component: CampaignFrame,
  // Its GM looks at it as somebody not in it would.
  validateSearch: (search: Record<string, unknown>): { as?: 'stranger' } =>
    search.as === 'stranger' ? { as: 'stranger' } : {}
})
const overview = createRoute({
  getParentRoute: () => campaign,
  path: '/',
  component: Overview,
  staticData: { title: 'Campaign' }
})
const party = createRoute({
  getParentRoute: () => campaign,
  path: '/party',
  component: PartyTab,
  staticData: { title: 'Party' }
})
const sessions = createRoute({
  getParentRoute: () => campaign,
  path: '/sessions',
  component: SessionsTab,
  staticData: { title: 'Sessions' }
})
const session = createRoute({
  getParentRoute: () => campaign,
  path: '/sessions/$sessionId',
  component: SessionTab,
  staticData: { title: 'Session' }
})
const safety = createRoute({
  getParentRoute: () => campaign,
  path: '/safety',
  component: SafetyTab,
  staticData: { title: 'Safety' }
})
const surveys = createRoute({
  getParentRoute: () => campaign,
  path: '/surveys',
  component: SurveysTab,
  staticData: { title: 'Surveys' }
})
const settings = createRoute({
  getParentRoute: () => campaign,
  path: '/settings',
  component: SettingsTab,
  staticData: { title: 'Settings' }
})

/** One survey's answers, everybody's or one player's: a page of its own, not a tab. */
const surveyResults = createRoute({
  getParentRoute: () => shell,
  path: '/games/$slug/surveys/$surveyId',
  component: SurveyResults,
  validateSearch: (search: Record<string, unknown>): { player?: string } =>
    typeof search.player === 'string' ? { player: search.player } : {},
  staticData: { title: 'Survey' }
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
const inbox = createRoute({
  getParentRoute: () => shell,
  path: '/inbox',
  component: Inbox,
  staticData: { title: 'Inbox' }
})

/** The agenda as a list or a month; `month` is YYYY-MM. Anything else reads as the list. */
export interface AgendaSearch {
  view?: 'list' | 'month'
  month?: string
  /** Everything you can see, not your campaigns alone. */
  all?: true
}
const agendaSearch = (search: Record<string, unknown>): AgendaSearch => ({
  ...(search.view === 'month' ? { view: 'month' as const } : {}),
  ...(typeof search.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(search.month)
    ? { month: search.month }
    : {}),
  ...(search.all === true ? { all: true as const } : {})
})
const agenda = createRoute({
  getParentRoute: () => shell,
  path: '/agenda',
  component: Agenda,
  staticData: { title: 'Agenda' },
  validateSearch: agendaSearch
})
/** Where whoever ran a campaign worked on it, before each had one page. Somebody who runs none has nothing to do there. */
function Tables() {
  const search = tables.useSearch()
  const me = useMe().data
  const runs = me?.signedIn === true && me.runsTable
  const show = runs || Object.keys(search).length ? 'run' : 'yours'
  return <Navigate to="/games" search={{ show, ...search }} replace />
}
const tables = createRoute({
  getParentRoute: () => shell,
  path: '/tables',
  validateSearch: runSearch,
  component: Tables
})
const moved = createRoute({
  getParentRoute: () => shell,
  path: '/tables/$id',
  component: Moved,
  staticData: { title: 'Campaign' }
})
const movedTab = createRoute({
  getParentRoute: () => shell,
  path: '/tables/$id/$',
  component: Moved,
  staticData: { title: 'Campaign' }
})
/** Everybody in the campaigns you run. */
const people = createRoute({
  getParentRoute: () => shell,
  path: '/people',
  component: People,
  staticData: { title: 'People' }
})
/** A survey your GM sent you, from the Inbox or the DM. */
const survey = createRoute({
  getParentRoute: () => shell,
  path: '/surveys/$id',
  component: SurveyPage,
  staticData: { title: 'Survey' }
})
/** Circles had a tab of their own: its old address opens Campaigns, and a circle's its settings. */
const circles = createRoute({
  getParentRoute: () => shell,
  path: '/circles',
  validateSearch: runSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/games', search: { show: 'run', ...search }, replace: true })
  }
})
const circlePage = createRoute({
  getParentRoute: () => shell,
  path: '/circles/$id',
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/circles/$id/settings', params, replace: true })
  }
})
const circleGames = createRoute({
  getParentRoute: () => shell,
  path: '/circles/$id/games',
  component: CircleGamesTab,
  staticData: { title: 'Circle' }
})
const circleSettings = createRoute({
  getParentRoute: () => shell,
  path: '/circles/$id/settings',
  component: CircleSettingsTab,
  staticData: { title: 'Circle' }
})
const circleChanges = createRoute({
  getParentRoute: () => shell,
  path: '/circles/$id/changes',
  component: CircleChangesTab,
  staticData: { title: 'Circle' }
})
const circleSignups = createRoute({
  getParentRoute: () => shell,
  path: '/circles/$id/signups',
  component: CircleSignupsTab,
  staticData: { title: 'Circle' }
})
const coc = createRoute({
  getParentRoute: () => shell,
  path: '/coc',
  component: Conduct,
  staticData: { title: 'Your code of conduct' }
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
/** Your account. `/profile` was its address before: it still answers. */
const account = createRoute({
  getParentRoute: () => shell,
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

/** The slideshow of Kith's own games, for anyone; About links here. */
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
 * reset password, confirm an email. The emails link to
 * the last three; the last adds an email and password to an account made with
 * Discord or Google.
 */
const signInPages = (
  [
    ['/sign-in', 'sign-in', 'Sign in'],
    ['/sign-up', 'sign-up', 'Create account'],
    ['/forgot-password', 'forgot', 'Forgot password'],
    ['/reset-password', 'reset', 'Reset password'],
    ['/verify-email', 'verify', 'Confirm your email'],
    ['/add-password', 'add-password', 'Choose a password']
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
    home,
    find,
    games,
    campaign.addChildren([overview, party, sessions, session, safety, surveys, settings]),
    surveyResults,
    gamePage,
    inbox,
    agenda,
    tables,
    moved,
    movedTab,
    people,
    survey,
    circles,
    circlePage,
    circleSettings,
    circleGames,
    circleChanges,
    circleSignups,
    account,
    coc,
    whatsNew,
    rules,
    profile,
    table,
    knowledge
  ]),
  slideshow,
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

/** Whether anybody has done anything on this page yet. */
let touched = false
for (const act of ['pointerdown', 'keydown', 'click'])
  addEventListener(act, () => (touched = true), { capture: true, once: true })

router.subscribe('onResolved', ({ fromLocation, toLocation }) => {
  noteCameFrom(fromLocation?.pathname)
  sendView(toLocation.pathname)
  // An old address goes on to its new one by itself: that is still the first page.
  if (!fromLocation || !touched) firstPage()
  else if (fromLocation.href !== toLocation.href) arrived()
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
