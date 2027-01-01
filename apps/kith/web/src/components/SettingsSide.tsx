import { Link, useParams, useRouterState } from '@tanstack/react-router'
import { useCampaignPlan } from '../api.ts'
import { useCirclesIRun } from '../circles.ts'
import { PARTS, type Part } from '../settings-parts.ts'
import { SideNav } from './SideNav.tsx'

/** The boxes on Settings' first page, by the names on them. */
const FIRST = [
  ['campaign', 'Campaign'],
  ['when', 'When and where'],
  ['conclude', 'Break or conclude']
] as const

/** A campaign's Settings, in its side: the boxes of the first page, then its other pages. */
export function SettingsSide({ slug }: { slug: string }) {
  const hash = useRouterState({ select: state => state.location.hash })
  const { part } = useParams({ strict: false })
  return (
    <SideNav label="Settings">
      {FIRST.map(([id, label]) => (
        <Link
          key={id}
          to="/campaigns/$slug/settings"
          params={{ slug }}
          hash={id}
          resetScroll={false}
          // Said here: the first page is current for none of its boxes until one is gone to.
          activeOptions={{ exact: true, includeHash: true }}
          {...(!part && hash === id ? { 'aria-current': 'location' as const } : {})}
        >
          {label}
        </Link>
      ))}
      <hr />
      {(Object.keys(PARTS) as Part[]).map(id => (
        <Link
          key={id}
          to="/campaigns/$slug/settings/$part"
          params={{ slug, part: id }}
          resetScroll={false}
          {...(part === id ? { 'aria-current': 'page' as const } : {})}
        >
          {PARTS[id]}
        </Link>
      ))}
      {part === 'more' ? <MoreBoxes slug={slug} at={hash} /> : null}
    </SideNav>
  )
}

/** The boxes under More, by the names on them; two are there only for some campaigns. */
function MoreBoxes({ slug, at }: { slug: string; at: string }) {
  const plan = useCampaignPlan(slug).data
  const { circles } = useCirclesIRun()
  if (!plan) return null
  const boxes = [
    ['seats', 'Seats and sessions'],
    ['time-zone', 'Time zone'],
    ...(plan.canMakeOn || plan.makingOn ? [['game-site', 'On a game site'] as const] : []),
    ...(plan.runsCircle && circles.some(c => c.id !== plan.circleId)
      ? [['circle', 'Circle'] as const]
      : []),
    ['embed', 'Embed card']
  ] as const
  return boxes.map(([id, label]) => (
    <a
      key={id}
      className="side-under"
      href={`#${id}`}
      aria-current={at === id ? 'location' : undefined}
    >
      {label}
    </a>
  ))
}
