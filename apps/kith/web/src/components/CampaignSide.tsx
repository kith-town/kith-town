import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useCampaign, meets, untilBack } from '../campaign.ts'
import { useCampaignConduct } from '../conduct.ts'
import { useCampaignPlan } from '../api.ts'
import { useInviteLink } from '../roster.ts'
import { GhostLines } from './Ghosts.tsx'
import { keepRow, wasRowless } from '../was-signed-in.ts'
import { STATE } from './Lifecycle.tsx'
import { Counted, SideNav } from './SideNav.tsx'

/**
 * Beside a campaign's tabs: what it is, in two lines, and the way to what its players look for
 * again. On a phone the links alone, in one row, over the Overview they are on.
 */
export function CampaignSide({ overview, waiting }: { overview: boolean; waiting: boolean }) {
  const { slug } = useCampaign()
  const [rowless] = useState(() => wasRowless(slug))
  return waiting ? (
    <>
      <div className="beside-only">
        <GhostLines />
      </div>
      {overview && !rowless ? <div className="side-room" /> : null}
    </>
  ) : (
    <Known overview={overview} />
  )
}

function Known({ overview }: { overview: boolean }) {
  const { slug, home, runs, safety } = useCampaign()
  const conduct = useCampaignConduct(slug)
  // For the people in it, that is on the Safety tab.
  const says =
    !safety && ((conduct.data?.campaign ?? null) !== null || Boolean(conduct.data?.gms.length))
  const any = home ? says || home.links.length > 0 : undefined
  useEffect(() => {
    if (any !== undefined && !conduct.isLoading) keepRow(slug, any)
  }, [slug, any, conduct.isLoading])
  if (conduct.isLoading) return <CampaignSide overview={overview} waiting />
  if (!home) return <PlanLine id={slug} />
  const { listing, links } = home
  const where = listing.where === 'voice' ? 'Voice' : listing.where
  const system = listing.system ?? listing.game?.name
  const to = { to: '/games/$slug', params: { slug } } as const
  return (
    <>
      {listing.heroUrl ? (
        <img className="side-art beside-only" src={listing.heroUrl} alt="" />
      ) : null}
      <div className="beside-only">
        <p className="side-line">
          {[
            listing.state in STATE
              ? `${STATE[listing.state as keyof typeof STATE]}${untilBack(listing)}`
              : null,
            // After a date, a comma would read as part of it.
            system
          ]
            .filter(Boolean)
            .join(untilBack(listing) ? ' · ' : ', ')}
        </p>
        <p className="side-line">
          {[meets(listing).join(', '), where].filter(Boolean).join(' · ')}
        </p>
      </div>
      {any ? (
        <SideNav label="On the campaign’s page" beside={!overview}>
          <div>
            {says ? (
              <Link {...to} activeOptions={{ includeHash: true }} hash="conduct">
                Code of conduct
              </Link>
            ) : null}
            {links.length ? (
              <Link {...to} activeOptions={{ includeHash: true }} hash="links">
                <Counted count={links.length}>Links</Counted>
              </Link>
            ) : null}
          </div>
        </SideNav>
      ) : null}
      {runs && listing.state !== 'CONCLUDED' ? (
        <SideNav label="For the GM" beside>
          <div>
            <h2>For you</h2>
            {listing.visibility === 'public' ? (
              <Link {...to} search={{ as: 'stranger' }}>
                See the public page
              </Link>
            ) : null}
            <CopyInvite id={slug} />
          </div>
        </SideNav>
      ) : null}
    </>
  )
}

/** What it is, for a GM who may not read its home. */
function PlanLine({ id }: { id: string }) {
  const plan = useCampaignPlan(id).data
  return plan ? (
    <p className="side-line beside-only">
      {[STATE[plan.state], plan.system].filter(Boolean).join(', ')}
    </p>
  ) : null
}

function CopyInvite({ id }: { id: string }) {
  const link = useInviteLink(id).data
  const [copied, setCopied] = useState(false)
  // A test campaign, or one Kith.town doesn't run, has none.
  if (!link) return null
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // No clipboard: the Party tab has the address, selectable.
    }
  }
  return (
    <button type="button" onClick={() => void copy()}>
      <span aria-live="polite">{copied ? 'Copied' : 'Copy the invite link'}</span>
    </button>
  )
}
