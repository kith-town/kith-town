import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import {
  Link,
  Navigate,
  Outlet,
  useParams,
  useRouterState,
  useSearch
} from '@tanstack/react-router'
import { ApiError, useCampaignPlan, useMe, useMyTables, type CampaignHome } from '../api.ts'
import { useCampaign, useHome } from '../campaign.ts'
import { CampaignSide } from '../components/CampaignSide.tsx'
import { GhostMain, GhostName, Ghosts, Named } from '../components/Ghosts.tsx'
import { Header } from '../components/Header.tsx'
import { LinkRow } from '../components/LinkRow.tsx'
import { OnSites, OnSitesRoom, sitesOf } from '../components/OnSites.tsx'
import { MembersOnly } from '../components/MembersOnly.tsx'
import { Unloaded } from '../components/Notice.tsx'
import { SettingsSide } from '../components/SettingsSide.tsx'
import { SignupButtons } from '../components/SignupButtons.tsx'
import { SplitPage } from '../components/SplitPage.tsx'
import { WikiLinks } from '../components/WikiLink.tsx'
import { WikiSide } from '../components/WikiSide.tsx'
import { useGameApp } from '../pwa.ts'
import { usePageTitle } from '../title.ts'
import { useTogetherInside } from '../together.ts'
import { keepRan, keepSites, ranBefore, sitesBefore } from '../was-signed-in.ts'
import { Poster, PosterBlank } from './Poster.tsx'

/** A campaign's tabs, in order. Everybody in it has the first five; its GM has them all. */
const TABS = [
  { to: '/games/$slug', label: 'Overview', gm: false },
  { to: '/games/$slug/party', label: 'Party', gm: false },
  { to: '/games/$slug/sessions', label: 'Sessions', gm: false },
  { to: '/games/$slug/wiki', label: 'Wiki', gm: false },
  { to: '/games/$slug/safety', label: 'Safety', gm: false },
  { to: '/games/$slug/surveys', label: 'Surveys', gm: true },
  { to: '/games/$slug/settings', label: 'Settings', gm: true }
] as const

/** Parts the Overview had before the Safety tab: the GM's notes about a new line still link to one. */
const NOW_SAFETY: readonly string[] = ['lines', 'conduct', 'suggestions']

/** The tab at this address, and whether only its GM may open the page. A session's own page is under Sessions. */
function useTab() {
  const { slug = '' } = useParams({ strict: false })
  // The page that is drawn, not the address: that changes first, with the last page still up.
  const path = useRouterState({ select: state => state.matches.at(-1)?.pathname ?? '' })
  // The campaign's own address is encoded in the path as the router writes it; what follows never is.
  const [, , , at = '', under = ''] = path.split('/')
  const tab = TABS.find(one => one.to === `/games/$slug/${at}`) ?? TABS[0]
  return {
    slug,
    tab,
    gmOnly: tab.gm || (at === 'sessions' && under !== ''),
    /** Open at a page of the wiki, which has a name of its own. */
    named: at === 'wiki' && under !== ''
  }
}

/**
 * A campaign's one page: `/games/<slug>`, with a tab for each part of it. Its players and its GM
 * read the same page; only a GM has the last two tabs, and on the others what they can change.
 * It is the route its tabs share, so changing tab changes only what is under them: the keyboard's
 * place, the tab row's and the page's all hold. Signed out it is a poster (`Poster`).
 */
export function CampaignFrame() {
  const { slug } = useParams({ from: '/shell/games/$slug' })
  const { as } = useSearch({ from: '/shell/games/$slug' })
  const signedIn = useMe().data?.signedIn === true
  const home = useHome(slug)
  const refused = home.error instanceof ApiError && home.error.status === 404
  // Asked again, as on the way back to this window, a refusal is forgotten until the next answer: it stands until then.
  const [refusedOf, setRefusedOf] = useState<string>()
  if (refused && refusedOf !== slug) setRefusedOf(slug)
  const missing = refused || (home.isPending && refusedOf === slug)
  // A test campaign is its circle's GM's alone to look at, but its own GM still runs it.
  const tables = useMyTables(signedIn && missing)
  const listed = missing ? tables.data?.find(table => table.id === slug) : undefined
  // The list may be minutes old, or not have come: a campaign missing from it is asked for itself.
  const unlisted = signedIn && missing && !tables.isLoading && !listed
  const plan = useCampaignPlan(slug, unlisted)
  const refusedPlan = plan.error instanceof ApiError && plan.error.status === 404
  const kept = listed ?? (unlisted && !refusedPlan ? plan.data : undefined)
  const client = useQueryClient()
  const stale = unlisted && tables.isSuccess && plan.isSuccess
  useEffect(() => {
    if (stale) void client.invalidateQueries({ queryKey: ['my-tables'] })
  }, [stale, client])
  const here = missing ? undefined : home.data?.home
  const runs = here ? here.canName : kept !== undefined
  useGameApp(here ? slug : undefined)
  const known = here !== undefined || missing
  useEffect(() => {
    if (signedIn && known) keepRan(slug, runs)
  }, [signedIn, known, slug, runs])
  const links = here?.links
  useEffect(() => {
    if (signedIn && links)
      keepSites(
        slug,
        sitesOf(links).map(({ site }) => site)
      )
  }, [signedIn, slug, links])

  // An old address must never dead-end (Jrvs): a campaign this person cannot see goes to the list
  // of campaigns, or signed out is asked to sign in. Any other failure says so.
  if (missing && !kept) {
    if (!signedIn)
      return (
        <>
          <Header coal />
          <MembersOnly />
        </>
      )
    if (tables.isLoading || plan.errorUpdateCount === 0) return <CampaignBlank />
    if (!refusedPlan) return <NotLoaded query={plan} />
    // Seen a moment ago, they have just left it: nothing to explain.
    return <Navigate to="/games" search={home.data ? {} : { gone: true }} replace />
  }
  if (!here && !kept) {
    if (home.errorUpdateCount === 0) return signedIn && !as ? <CampaignBlank /> : <PosterBlank />
    return (
      <>
        {signedIn && !as ? null : <Header coal />}
        <NotLoaded query={home} />
      </>
    )
  }
  if (here && !signedIn) return <Poster listing={here.listing} />
  if (here && as === 'stranger' && runs)
    return (
      <Poster
        listing={here.listing}
        back={
          <Link to="/games/$slug" params={{ slug }} className="btn">
            Back to the campaign
          </Link>
        }
      />
    )
  // Somebody a GM sent their stranger's view to: it is only the GM's to look at.
  if (as) return <Navigate to="/games/$slug" params={{ slug }} replace />
  return <Page name={here?.listing.name ?? kept?.name ?? 'A campaign'} />
}

const NotLoaded = ({ query }: { query: UseQueryResult }) => (
  <SplitPage over={<Back />} name="Kith.town couldn’t load this campaign">
    <div className="stack halves-main">
      <Unloaded what="This campaign" query={query} />
    </div>
  </SplitPage>
)

/** The tabs where somebody writes what can link to the wiki. */
const WRITES: readonly string[] = ['Wiki', 'Sessions']
/** Whether a recap has a link to draw. */
const linked = (home: CampaignHome | undefined) =>
  home?.past.some(session => session.recaps.some(recap => recap.body.includes('[['))) === true

function Page({ name }: { name: string }) {
  const { slug, home, runs, gm, plays, safety } = useCampaign()
  const hash = useRouterState({ select: state => state.location.hash })
  const { tab, gmOnly, named } = useTab()
  // Runs its circle, or is only interested: the wiki is for the people in the campaign.
  const wiki = home !== undefined && plays
  usePageTitle(named ? undefined : tab === TABS[0] ? name : `${tab.label}, ${name}`)
  // Its tabs stand; what is under them comes in at once, tab by tab.
  const together = useTogetherInside()
  useHash(together['data-waiting'] !== 'held')
  // A player at a GM's address, and a GM whose campaign has no Overview for them: nothing of it is drawn on the way.
  if (gmOnly && !runs) return <Navigate to="/games/$slug" params={{ slug }} replace />
  if (!home && tab === TABS[0])
    return <Navigate to="/games/$slug/sessions" params={{ slug }} replace />
  if (tab.label === 'Safety' && !safety)
    return <Navigate to="/games/$slug" params={{ slug }} replace />
  if (tab.label === 'Wiki' && !wiki) return <Navigate to="/games/$slug" params={{ slug }} replace />
  if (tab === TABS[0] && safety && NOW_SAFETY.includes(hash))
    return <Navigate to="/games/$slug/safety" params={{ slug }} hash={hash} replace />
  const listing = home?.listing
  // Once it runs, a player has their seat on the roster: here is only what is left to do.
  const wayIn =
    listing &&
    !gm &&
    (listing.state === 'CONCLUDED'
      ? false
      : listing.mine === 'in' && listing.state !== 'FORMING'
        ? listing.invite !== null
        : listing.mine !== null || listing.open)
  const links = home?.links ?? []
  return (
    <SplitPage
      over={
        <>
          <Back />
          {listing?.logoUrl ? (
            <img className="base-logo beside-only" src={listing.logoUrl} alt="" />
          ) : null}
        </>
      }
      name={<Named of={`name:${slug}`}>{name}</Named>}
      sideLabel="The campaign"
      side={
        tab.label === 'Settings' ? (
          <SettingsSide slug={slug} />
        ) : tab.label === 'Wiki' ? (
          <WikiSide slug={slug} />
        ) : (
          <CampaignSide overview={tab === TABS[0]} waiting={false} />
        )
      }
      actions={
        wayIn || sitesOf(links).length ? (
          <>
            {wayIn ? <SignupButtons listing={listing} /> : null}
            <OnSites links={links} />
          </>
        ) : undefined
      }
      tabs={
        <CampaignTabs
          slug={slug}
          current={tab.label}
          gm={runs}
          overview={home !== undefined}
          safety={safety}
          wiki={wiki}
        />
      }
    >
      <div className="stack halves-main" {...together}>
        <h2 className="visually-hidden">{tab.label}</h2>
        <Ghosts when={together} />
        <WikiLinks slug={slug} asked={wiki && (WRITES.includes(tab.label) || linked(home))}>
          <Outlet />
        </WikiLinks>
      </div>
    </SplitPage>
  )
}

function CampaignTabs({
  slug,
  current,
  gm,
  overview = true,
  safety = true,
  wiki = true
}: {
  slug: string
  current: string
  gm: boolean
  overview?: boolean
  safety?: boolean
  wiki?: boolean
}) {
  return (
    <LinkRow aria-label="Campaign" className="table-tabs campaign-tabs">
      {TABS.filter(
        tab =>
          (gm || !tab.gm) &&
          (overview || tab !== TABS[0]) &&
          (safety || tab.label !== 'Safety') &&
          (wiki || tab.label !== 'Wiki')
      ).map(({ to, label }) => (
        <Link
          key={to}
          to={to}
          params={{ slug }}
          resetScroll={false}
          activeOptions={{ exact: true, includeSearch: false }}
          {...(label === current ? { 'aria-current': 'page' as const } : {})}
        >
          {label}
        </Link>
      ))}
    </LinkRow>
  )
}

/** A campaign before anything is known of it: its tabs, as many as last time, and the room for the rest. */
export function CampaignBlank() {
  const { slug: named, id } = useParams({ strict: false })
  const slug = named ?? id ?? ''
  // Asked for at once, not after who is here.
  useHome(slug)
  const [gm] = useState(() => ranBefore(slug))
  const [sites] = useState(() => sitesBefore(slug))
  const { tab } = useTab()
  return (
    <SplitPage
      over={<Back />}
      name={<GhostName of={`name:${slug}`} />}
      sideLabel="The campaign"
      side={<CampaignSide overview={tab === TABS[0]} waiting />}
      actions={sites.length ? <OnSitesRoom sites={sites} /> : undefined}
      tabs={<CampaignTabs slug={slug} current={tab.label} gm={gm} />}
    >
      <GhostMain />
    </SplitPage>
  )
}

const Back = (): ReactNode => (
  <Link to="/games" className="halves-back">
    Campaigns
  </Link>
)

/** Goes to the part of the page its address names once it is there: the browser looked before it was. */
function useHash(shown: boolean) {
  const at = useRouterState({
    select: state => `${state.location.pathname}#${state.location.hash}`
  })
  const gone = useRef('')
  useLayoutEffect(() => {
    if (!shown || gone.current === at) return
    gone.current = at
    const hash = at.slice(at.indexOf('#') + 1)
    if (hash) document.getElementById(hash)?.scrollIntoView()
  }, [shown, at])
}
