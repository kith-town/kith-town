import { shownZone } from '../zone.ts'
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { CampaignCard } from '@kithtown/ui/kith/react/campaign-card'
import type { CampaignCardData } from '@kithtown/ui/kith/campaign-card'
import { FRONT_HIGHLIGHT, SITE_COPY } from '../../../src/site-copy.ts'
import { useDirectory } from '../directory.ts'
import { signInHref } from '../signin.ts'
import { ModeArt } from '../components/ModeArt.tsx'
import { Header } from '../components/Header.tsx'
import { clearFarewell, farewell } from '../farewell.ts'

/** The first circle's slug, as drizzle/0027_circles.sql made it (its id, `FIRST_CIRCLE_ID`, too): Kith's own tables. */
const HOME_CIRCLE_SLUG = 'kith'

/**
 * The front page for somebody who has not signed in: what Kith is, a way to
 * run a campaign (sign in, name a circle, make it there), and Kith's
 * own tables. Behind the words stand the campaigns Kith shows the world,
 * as their campaign cards, over the shared-seats lattice.
 * The slideshow of Kith's own tables is at `/slideshow`.
 */
export function Front() {
  const copy = SITE_COPY.front
  // Shown once, after deactivating or deleting an account: leaving the page drops it.
  const [said] = useState(farewell)
  useEffect(() => clearFarewell, [])
  const directory = useDirectory()
  const campaigns = directory.data?.campaigns ?? []
  return (
    <>
      <Header />
      <div className="front-stage seats-ground">
        {campaigns.length > 0 ? (
          <Lanes campaigns={campaigns} />
        ) : directory.isSuccess ? (
          <ModeArt name="kith-mark" className="lit-seat" />
        ) : null}
        <main className="page front">
          <div className="front-words">
            {said ? (
              <p className="notice" role="status">
                {said}
              </p>
            ) : null}
            <h1>
              <Highlight text={copy.title} word={FRONT_HIGHLIGHT} />
            </h1>
            <p>{copy.body}</p>
            <div className="row">
              <Button variant="primary" href={signInHref('/tables')}>
                Run a campaign
              </Button>
              <Link to="/c/$slug" params={{ slug: HOME_CIRCLE_SLUG }}>
                Peek at our campaigns
              </Link>
            </div>
          </div>
        </main>
      </div>
    </>
  )
}

/** The title with one word in ember. */
function Highlight({ text, word }: { text: string; word: string }) {
  const at = text.indexOf(word)
  if (at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <span className="front-highlight">{word}</span>
      {text.slice(at + word.length)}
    </>
  )
}

/** Each card's width and the gap around it (styles.css `.front-lane`). */
const CARD_WIDTH = 300
const GAP = 22
/** A card's height at that width, near enough, until a real lane is measured. */
const LANE_HEIGHT = 244
/** Cards in a lane at least, however few campaigns there are. */
const PER_LANE = 8

/**
 * Lanes of campaign cards behind the words, packed edge to edge down the whole
 * screen however tall or wide it is, fading out at both sides (styles.css). They
 * stand still: nothing here moves without a way to stop it (WCAG 2.2.2). Decoration
 * only: it is inert and hidden from screen readers, since every campaign in it
 * is a click away on its own page.
 */
function Lanes({ campaigns }: { campaigns: CampaignCardData[] }) {
  const [ref, { lanes, perLane }] = useLaneFit()
  return (
    <div ref={ref} className="front-lanes" aria-hidden="true" inert>
      {Array.from({ length: lanes }, (_, lane) => {
        const cards = laneOf(campaigns, lane, lanes, perLane)
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: lanes are positions
          <div key={lane} className="front-lane">
            {cards.map((campaign, i) => (
              <CampaignCard
                // biome-ignore lint/suspicious/noArrayIndexKey: a campaign may appear more than once in a lane
                key={`${campaign.slug}:${i}`}
                className="front-card"
                campaign={campaign}
                timeZone={shownZone()}
              />
            ))}
          </div>
        )
      })}
    </div>
  )
}

type LaneFit = { lanes: number; perLane: number }

/** How many lanes cover a stage this size top to bottom (one spare, cut in half at each edge), and how many cards make a lane wider than it. */
function fit(width: number, height: number, laneHeight: number): LaneFit {
  return {
    lanes: Math.max(3, Math.ceil(height / (laneHeight + GAP)) + 1),
    perLane: Math.max(PER_LANE, Math.ceil(width / (CARD_WIDTH + GAP)) + 1)
  }
}

/** The lane fit for the lanes' own box, measured (with a real lane's height once one is drawn) and kept up to date as it changes size. */
function useLaneFit(): [RefObject<HTMLDivElement | null>, LaneFit] {
  const ref = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState(() =>
    typeof window === 'undefined'
      ? fit(1600, 900, LANE_HEIGHT)
      : fit(window.innerWidth, window.innerHeight, LANE_HEIGHT)
  )
  // Before it is first painted, so a lane more or less never moves the ones there.
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    const measure = () => {
      const lane = box.firstElementChild as HTMLElement | null
      const laneHeight = lane && lane.offsetHeight > 40 ? lane.offsetHeight : LANE_HEIGHT
      const next = fit(box.clientWidth, box.clientHeight, laneHeight)
      setNow(was => (next.lanes === was.lanes && next.perLane === was.perLane ? was : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    if (box.firstElementChild) observer.observe(box.firstElementChild)
    return () => observer.disconnect()
  }, [])
  return [ref, now]
}

/** A lane: the campaigns from a different starting point per lane, repeated to fill it. */
function laneOf(
  campaigns: CampaignCardData[],
  lane: number,
  lanes: number,
  perLane: number
): CampaignCardData[] {
  const count = Math.max(perLane, campaigns.length)
  const start = Math.floor((lane * campaigns.length) / lanes) + lane
  return Array.from(
    { length: count },
    (_, i) => campaigns[(start + i) % campaigns.length] as CampaignCardData
  )
}
