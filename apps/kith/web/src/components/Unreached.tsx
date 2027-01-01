import type { ReactNode } from 'react'
import { useRouterState } from '@tanstack/react-router'
import type { useMe } from '../api.ts'
import { HomeBlank } from '../pages/Home.tsx'
import { AccountBlank } from '../pages/Account.tsx'
import { AgendaBlank } from '../pages/Agenda.tsx'
import { CampaignBlank } from '../pages/Campaign.tsx'
import { GamesBlank } from '../pages/Games.tsx'
import { InboxBlank } from '../pages/Inbox.tsx'
import { PeopleBlank } from '../pages/People.tsx'
import { PosterBlank } from '../pages/Poster.tsx'
import { SurveyBlank } from '../pages/SurveyPage.tsx'
import { SurveyResultsBlank } from '../pages/SurveyResults.tsx'
import { accountWidth } from '../was-signed-in.ts'
import { Header } from './Header.tsx'
import { SplitBlank } from './SplitPage.tsx'
import { NobodyHere } from './Stage.tsx'

/** Whether asking who is here has failed and nothing is known yet. True while it is asked again, so the page holds still. */
export function unreached(me: ReturnType<typeof useMe>): boolean {
  return me.data === undefined && me.errorUpdateCount > 0
}

/** The pages that stand under their own names from the first frame. */
const PAGES: Record<string, () => ReactNode> = {
  '': HomeBlank,
  agenda: AgendaBlank,
  campaigns: GamesBlank,
  inbox: InboxBlank,
  people: PeopleBlank,
  account: AccountBlank,
  surveys: SurveyBlank
}
const TABS = ['', 'party', 'sessions', 'wiki', 'safety', 'surveys', 'settings']

/** Whether this address is one of a campaign's own, now or before each had one page. */
const onCampaign = (path: string) => {
  const [, at, id, tab = '', under] = path.split('/')
  // A survey's answers are a page of their own.
  if (tab === 'surveys' && under) return false
  return id ? at === 'tables' || (at === 'campaigns' && TABS.includes(tab)) : false
}

/** The page at this address as it stands before its answers, for whoever was signed in here last. */
function Blank() {
  const path = useRouterState({ select: state => state.location.pathname })
  if (onCampaign(path)) return <CampaignBlank />
  if (/^\/campaigns\/[^/]+\/surveys\/[^/]/.test(path)) return <SurveyResultsBlank />
  const [, at = '', under] = path.split('/')
  const Page = under && at !== 'surveys' ? undefined : PAGES[at]
  if (Page) return <Page />
  return (
    <SplitBlank
      beside={/^\/(?:campaigns|changelog|circles)(?:\/|$)/.test(path)}
      tabbed={path.startsWith('/circles/')}
    />
  )
}

/**
 * What a page shows until Kith knows who is looking. Where somebody was signed in last time it is
 * already their page, in its own colours, with room held for what is coming; anybody else gets the
 * header over an empty page. Once asking has failed, it says it is being tried again. `useMe` does
 * the trying, and the page opens at the address it was asked for.
 */
export function Unreached({ me }: { me: ReturnType<typeof useMe> }) {
  const path = useRouterState({ select: state => state.location.pathname })
  if (!unreached(me))
    return accountWidth() === null ? (
      // Signed out, a campaign's page is its poster.
      path.startsWith('/campaigns/') && onCampaign(path) ? (
        <PosterBlank />
      ) : (
        <>
          <Header />
          <main className="page" aria-busy="true" />
        </>
      )
    ) : (
      <>
        <Header coal />
        <Blank />
      </>
    )
  return (
    <>
      <Header />
      <NobodyHere title="Kith.town can’t be reached">
        <p className="muted" role="status">
          Trying again. This page opens by itself once it answers.
        </p>
      </NobodyHere>
    </>
  )
}
