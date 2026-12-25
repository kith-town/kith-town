import { Link } from '@tanstack/react-router'
import { useHomes, useMe, useMyTables } from '../api.ts'
import type { Show } from '../router.tsx'
import { Counted, SideNav } from './SideNav.tsx'

export const VIEWS: Record<Show, string> = {
  yours: 'Yours',
  run: 'You run',
  others: 'Others',
  concluded: 'Concluded'
}

/** The campaigns each list on Campaigns has, and how many you run. */
export function useCampaignLists() {
  const all = useHomes().data?.games
  const tables = useMyTables().data
  const live = all?.filter(game => game.state !== 'CONCLUDED')
  return {
    yours: live?.filter(game => game.mine),
    others: live?.filter(game => !game.mine),
    concluded: all?.filter(game => game.state === 'CONCLUDED'),
    // One that has concluded is under Concluded, unless that list hasn't got it: a test one is only here.
    run: tables?.filter(
      table => table.state !== 'CONCLUDED' || (all && !all.some(game => game.slug === table.id))
    ),
    /** Has run one at all, concluded or not. */
    everRan: tables ? tables.length > 0 : undefined
  }
}

/** Beside Campaigns: which of them to show, and, for whoever runs one, the people in theirs. */
export function CampaignsSide({ current }: { current: Show | undefined }) {
  const lists = useCampaignLists()
  const me = useMe().data
  const runsOne = lists.everRan ?? (me?.signedIn === true && me.runsTable)
  return (
    <SideNav label="Which campaigns">
      <div>
        {(Object.keys(VIEWS) as Show[]).map(show => (
          <Link
            key={show}
            to="/games"
            search={{ show }}
            resetScroll={false}
            activeOptions={{ exact: true }}
            {...(show === current ? { 'aria-current': 'page' as const } : {})}
          >
            <Counted count={lists[show]?.length}>{VIEWS[show]}</Counted>
          </Link>
        ))}
        {runsOne ? <Link to="/people">People</Link> : null}
      </div>
    </SideNav>
  )
}
