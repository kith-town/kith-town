import { Link, useParams } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { GameSummary, Listing } from '../api.ts'
import { meets, useHome } from '../campaign.ts'
import { SignupButtons } from '../components/SignupButtons.tsx'
import { usePageTitle } from '../title.ts'
import { StillSlide } from './Landing.tsx'

/** What a slide says about nobody but its organiser: no seats, no next session. */
const BLANK = {
  pitch: null,
  logoUrl: null,
  soundUrl: null,
  players: 0,
  capacity: null,
  next: null,
  mine: false,
  runs: false
} as const

/** A listing as a slide: what it is and who runs it, with nothing about who plays. */
function listingSlide(listing: Listing): GameSummary {
  return {
    ...BLANK,
    kind: 'campaign',
    slug: listing.id,
    name: listing.name,
    state: listing.state,
    label: listing.system ?? listing.game?.name ?? null,
    tagline: listing.tagline,
    pitch: listing.pitch,
    imageUrl: listing.heroUrl ?? listing.logoUrl,
    lead: listing.lead,
    soundUrl: listing.soundUrl,
    open: listing.open
  }
}

/** Whose campaign it is and, when anyone may see it, its regular day and time. Never where. */
function Facts({ listing }: { listing: Listing }) {
  const when = listing.visibility === 'public' ? meets(listing).join(', ') : ''
  return (
    <p className="row" style={{ gap: '4px 18px', fontSize: 14 }}>
      {when ? <span className="num">{when}</span> : null}
      <RunBy listing={listing} />
    </p>
  )
}

/**
 * Signed out, a campaign's page is its slide from the front page, standing
 * still: what the game is, who runs it, when a public one meets, and the way
 * in, nothing about who plays or where.
 * This is also what a game's join link shows: there is no separate splash. If
 * the game is accepting signups, "I Want To Play" is on it; if not, nothing is.
 * Its GM can look at it too (`back`).
 */
export function Poster({ listing, back }: { listing: Listing; back?: ReactNode }) {
  usePageTitle(listing.name)
  return (
    <StillSlide
      game={listingSlide(listing)}
      facts={<Facts listing={listing} />}
      action={back ?? (listing.open ? <SignupButtons listing={listing} /> : undefined)}
    />
  )
}

/** The poster before its answers, dark as it will be. They are asked for at once, not after who is here. */
export function PosterBlank() {
  const { slug } = useParams({ strict: false })
  useHome(slug ?? '')
  return <div className="show" data-st-mode="dark" aria-busy="true" />
}

/** The circle whose campaign it is, linked to its page, when it isn't Kith's own: the hub lists every circle's. */
export function RunBy({ listing }: { listing: Listing }) {
  const { id, name, slug } = listing.circle
  if (id === 'kith' || !name) return null
  return slug === null ? (
    <span>Run by {name}</span>
  ) : (
    <Link to="/c/$slug" params={{ slug }}>
      Run by {name}
    </Link>
  )
}
