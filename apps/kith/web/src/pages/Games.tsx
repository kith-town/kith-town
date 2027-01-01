import { Link, useSearch } from '@tanstack/react-router'
import { SITE_COPY } from '../../../src/site-copy.ts'
import { useHomes } from '../api.ts'
import { CampaignsSide, useCampaignLists } from '../components/CampaignsSide.tsx'
import { GhostMain, Ghosts } from '../components/Ghosts.tsx'
import { bySoonest, GameGrid } from '../components/GameGrid.tsx'
import { useTogether } from '../together.ts'
import { SplitPage } from '../components/SplitPage.tsx'
import { Unloaded } from '../components/Notice.tsx'
import type { Show } from '../search.ts'
import { usePageTitle } from '../title.ts'
import { YouRun } from './YouRun.tsx'

const TITLES: Record<Show, string> = {
  yours: 'Your campaigns',
  run: 'Campaigns you run',
  others: 'Other campaigns',
  concluded: 'Concluded campaigns'
}
const NONE: Record<Exclude<Show, 'run'>, string> = {
  yours: 'You’re not in a campaign yet. Got an invite? Open the link your GM sent you.',
  others: 'No other campaigns you can see.',
  concluded: 'None has concluded yet.'
}

/** Every campaign there is for you, a list at a time: yours, the ones you run, and any others you can see. */
export function Games() {
  const homes = useHomes()
  const lists = useCampaignLists()
  const { gone, show: asked } = useSearch({ from: '/shell/campaigns' })
  // Somebody in none yet starts from what there is.
  const show = asked ?? (lists.yours?.length || !lists.others?.length ? 'yours' : 'others')
  // Held until it is known which list is shown, then list by list.
  const together = useTogether(asked)
  usePageTitle(TITLES[show])
  const list = show === 'run' ? undefined : lists[show]
  return (
    <SplitPage
      name={SITE_COPY.games.title}
      sideLabel="Which campaigns"
      side={<CampaignsSide current={show} />}
      actions={show === 'run' ? null : <RunOne />}
    >
      <div className="stack halves-main" {...together}>
        <h2 className="visually-hidden">{TITLES[show]}</h2>
        <Ghosts when={together} of="cards" />
        {gone ? (
          // The same words whether it is private, deleted or mistyped, so nobody learns of one by trying.
          <p className="notice" role="status">
            That page isn’t here, or only a campaign’s players can see it. If you should be in it,
            ask the GM for an invite link.
          </p>
        ) : null}
        {show === 'run' ? <YouRun /> : <Unloaded what="The campaigns" query={homes} />}
        {list?.length === 0 && show !== 'run' ? <p className="empty">{NONE[show]}</p> : null}
        {list?.length ? <GameGrid games={show === 'yours' ? bySoonest(list) : list} /> : null}
      </div>
    </SplitPage>
  )
}

/** Campaigns before its answers: which list it opens on isn't known, unless its address says. */
export function GamesBlank() {
  const { show } = useSearch({ strict: false })
  return (
    <SplitPage
      name={SITE_COPY.games.title}
      sideLabel="Which campaigns"
      side={<CampaignsSide current={show} />}
      actions={show === 'run' ? null : <RunOne />}
    >
      <GhostMain of="cards" />
    </SplitPage>
  )
}

const RunOne = () => (
  <Link to="/campaigns" search={{ show: 'run' }} className="btn">
    Run a campaign
  </Link>
)
