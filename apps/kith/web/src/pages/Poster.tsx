import { Link, useParams } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { JrvsWorksStamp } from '@kithtown/ui/react/jrvs-works-stamp'
import { KithTownStamp } from '@kithtown/ui/react/kithtown-stamp'
import type { Listing } from '../api.ts'
import { meets, useHome } from '../campaign.ts'
import { GameMarks } from '../components/GameMarks.tsx'
import { Header } from '../components/Header.tsx'
import { SeatSquares } from '../components/Squares.tsx'
import { SignupButtons } from '../components/SignupButtons.tsx'
import { LIT_TABLE_COAL } from '../components/TableMotif.tsx'
import { Markdown } from '../markdown.tsx'
import { usePageTitle } from '../title.ts'

/**
 * Signed out, a campaign's page is a poster, dark in either mode: what it is, when a public one
 * meets, whether a seat is free, who runs it, and the way in right under that. Never who plays,
 * nor where. This is also what a join link shows: there is no separate splash. One not accepting
 * sign-ups says so where the seats would be. It is one screen where that is enough, and scrolls
 * where it isn't. Its GM can look at it too (`back`).
 */
export function Poster({ listing, back }: { listing: Listing; back?: ReactNode }) {
  usePageTitle(listing.name)
  const art = listing.heroUrl ?? listing.logoUrl
  return (
    <div className="poster" data-st-mode="dark">
      {art ? (
        <div className="poster-art" style={{ backgroundImage: `url("${encodeURI(art)}")` }} />
      ) : (
        <img className="poster-mark" src={LIT_TABLE_COAL} alt="" aria-hidden="true" />
      )}
      <Header over />
      <main className="poster-main">
        <div className={art ? 'poster-words words-card' : 'poster-words'}>
          <h1>{listing.name}</h1>
          {listing.tagline ? <p className="show-tagline">{listing.tagline}</p> : null}
          {listing.pitch ? (
            <div className="show-pitch">
              <Markdown source={listing.pitch} />
            </div>
          ) : null}
          <Facts listing={listing} />
          <GameMarks system={null} soundUrl={listing.soundUrl} />
          {back ?? (listing.open ? <SignupButtons listing={listing} /> : null)}
        </div>
      </main>
      <footer className="poster-foot">
        <More listing={listing} />
        <Link to="/privacy">Privacy</Link>
        <span className="poster-stamps">
          <KithTownStamp />
          <JrvsWorksStamp />
        </span>
      </footer>
    </div>
  )
}

/** What somebody decides on. The day and the seats are for anyone only where anyone may see the campaign. */
function Facts({ listing }: { listing: Listing }) {
  const open = listing.visibility === 'public'
  const when = open ? meets(listing).join(', ') : ''
  const system = listing.system ?? listing.game?.name
  return (
    <ul className="poster-facts">
      {when ? <li className="num">{when}</li> : null}
      {open ? <Seats listing={listing} /> : null}
      {system ? <li>{system}</li> : null}
      {listing.lead ? <li className="gm-word">GM: {listing.lead.name}</li> : null}
    </ul>
  )
}

/** "1 seat open", or "Full": null where it takes nobody, or has no limit. */
export function seatsFree({ state, open, capacity, taken }: Listing): string | null {
  if (state === 'CONCLUDED' || capacity === null) return null
  const free = Math.max(0, capacity - taken)
  if (!open && (free !== 0 || state === 'FORMING')) return null
  return free === 0 ? 'Full' : free === 1 ? '1 seat open' : `${free} seats open`
}

function Seats({ listing }: { listing: Listing }) {
  const { state, open, capacity, taken } = listing
  if (state === 'CONCLUDED') return <li>Concluded</li>
  const free = capacity === null ? null : Math.max(0, capacity - taken)
  // Once it runs, a full one takes nobody: that it is full says why.
  if (!open && (free !== 0 || state === 'FORMING')) return <li>Not accepting signups</li>
  if (capacity === null) return null
  return (
    <li>
      <SeatSquares taken={taken} capacity={capacity} />
      {seatsFree(listing)}
    </li>
  )
}

/** The way on to its circle's other campaigns, where the circle has a page. */
function More({ listing: { circle } }: { listing: Listing }) {
  if (!circle.name || circle.slug === null) return null
  return (
    <Link to="/c/$slug" params={{ slug: circle.slug }}>
      More from {circle.name}
    </Link>
  )
}

/** The poster before its answers, dark as it will be. They are asked for at once, not after who is here. */
export function PosterBlank() {
  const { slug } = useParams({ strict: false })
  useHome(slug ?? '')
  return <div className="poster" data-st-mode="dark" aria-busy="true" />
}

/** The circle whose campaign it is, linked to its page, when it isn't Kith's own: the hub lists every circle's. */
export function RunBy({ listing }: { listing: Listing }) {
  const { id, name, slug } = listing.circle
  if (id === 'kith' || !name) return null
  return slug === null ? (
    <span>Part of {name}</span>
  ) : (
    <Link to="/c/$slug" params={{ slug }}>
      Part of {name}
    </Link>
  )
}
