import { useParams, useRouterState } from '@tanstack/react-router'
import type { useMe } from '../api.ts'
import { HomeBlank } from '../pages/Home.tsx'
import { CampaignBlank } from '../pages/TablePage.tsx'
import { accountWidth } from '../was-signed-in.ts'
import { DashboardBlank } from './Dashboard.tsx'
import { Header } from './Header.tsx'
import { SplitBlank } from './SplitPage.tsx'
import { NobodyHere } from './Stage.tsx'

/** Whether asking who is here has failed and nothing is known yet. True while it is asked again, so the page holds still. */
export function unreached(me: ReturnType<typeof useMe>): boolean {
  return me.data === undefined && me.errorUpdateCount > 0
}

/** The page at this address as it stands before its answers, for whoever was signed in here last. */
function Blank() {
  const path = useRouterState({ select: state => state.location.pathname })
  const { id } = useParams({ strict: false })
  if (id && path.startsWith('/tables/')) return <CampaignBlank id={id} />
  if (path === '/') return <HomeBlank />
  if (/^\/(?:inbox|agenda|tables|people|account|surveys)(?:\/|$)/.test(path))
    return <DashboardBlank />
  return (
    <SplitBlank
      beside={/^\/(?:games|coc|changelog|circles)(?:\/|$)/.test(path)}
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
  if (!unreached(me))
    return accountWidth() === null ? (
      <>
        <Header />
        <main className="page" aria-busy="true" />
      </>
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
