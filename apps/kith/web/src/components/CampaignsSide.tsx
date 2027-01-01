import { Link } from '@tanstack/react-router'
import { useHomes, useMe, useMyTables } from '../api.ts'
import { useCirclesIRun } from '../circles.ts'
import type { Show } from '../search.ts'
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

const CircleLink = ({ id, children }: { id: string; children: string }) => (
  <Link to="/circles/$id/settings" params={{ id }}>
    {children}
  </Link>
)

/** Beside Campaigns: which of them to show, and, for whoever runs one, the people in theirs and its circle. */
export function CampaignsSide({ current }: { current: Show | 'people' | undefined }) {
  const lists = useCampaignLists()
  const me = useMe().data
  const { circles } = useCirclesIRun()
  const runsOne = lists.everRan ?? (me?.signedIn === true && me.runsTable)
  return (
    <SideNav label="Which campaigns">
      <div>
        {(Object.keys(VIEWS) as Show[]).map(show => (
          <Link
            key={show}
            to="/campaigns"
            search={{ show }}
            resetScroll={false}
            activeOptions={{ exact: true }}
            {...(show === current ? { 'aria-current': 'page' as const } : {})}
          >
            <Counted count={lists[show]?.length}>{VIEWS[show]}</Counted>
          </Link>
        ))}
        {runsOne ? (
          <Link to="/people" {...(current === 'people' ? { 'aria-current': 'page' as const } : {})}>
            People
          </Link>
        ) : null}
        {circles.length === 1 ? <CircleLink id={circles[0]!.id}>Circle</CircleLink> : null}
      </div>
      {circles.length > 1 ? (
        <div>
          <h2>Circles</h2>
          {circles.map(circle => (
            <CircleLink key={circle.id} id={circle.id}>
              {circle.name}
            </CircleLink>
          ))}
        </div>
      ) : null}
    </SideNav>
  )
}
