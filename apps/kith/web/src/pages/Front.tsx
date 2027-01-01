import { shownZone } from '../zone.ts'
import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { CampaignCard } from '@kithtown/ui/kith/react/campaign-card'
import type { CampaignCardData } from '@kithtown/ui/kith/campaign-card'
import { FRONT_HIGHLIGHT, SITE_COPY } from '../../../src/site-copy.ts'
import { useDirectory } from '../directory.ts'
import { RUN_ONE, signUpHref } from '../signin.ts'
import { ModeArt } from '../components/ModeArt.tsx'
import { Header } from '../components/Header.tsx'
import { clearFarewell, farewell } from '../farewell.ts'
import { useOpenGame } from '../components/GameGrid.tsx'

/** The first circle's slug, as drizzle/0027_circles.sql made it (its id, `FIRST_CIRCLE_ID`, too): Kith's own tables. */
const HOME_CIRCLE_SLUG = 'kith'

/**
 * The front page for somebody who has not signed in: what Kith is, a way to
 * run a campaign (make an account, name a circle, make it there), and Kith's
 * own tables. Beside the words, or under them on a phone, stand a few of the campaigns Kith
 * shows the world, as their campaign cards. Nothing on it moves.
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
            <Button variant="primary" href={signUpHref(RUN_ONE)}>
              Run a campaign
            </Button>
            <Link to="/c/$slug" params={{ slug: HOME_CIRCLE_SLUG }}>
              See the campaigns
            </Link>
          </div>
        </div>
        {campaigns.length > 0 ? (
          <Wall campaigns={campaigns} />
        ) : directory.isSuccess ? (
          <ModeArt name="kith-mark" className="front-mark" />
        ) : null}
      </main>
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

/** How many campaigns stand beside the words, and how many of them a phone has room for (styles.css). */
const SHOWN = 4

/** Real campaigns, each once and still: those with a session coming first, the soonest at the top. */
function Wall({ campaigns }: { campaigns: CampaignCardData[] }) {
  const shown = [...campaigns]
    .sort((a, b) => (a.next ?? Number.POSITIVE_INFINITY) - (b.next ?? Number.POSITIVE_INFINITY))
    .slice(0, SHOWN)
  return (
    <section className="front-wall">
      <h2 className="visually-hidden">Campaigns on Kith.town</h2>
      {shown.map(campaign => (
        <FrontCard key={campaign.slug} campaign={campaign} />
      ))}
    </section>
  )
}

function FrontCard({ campaign }: { campaign: CampaignCardData }) {
  return (
    <CampaignCard
      campaign={{ ...campaign, url: `/campaigns/${encodeURIComponent(campaign.slug)}` }}
      byLabel=""
      nextLabel="Next"
      timeZone={shownZone()}
      onClick={useOpenGame(campaign.slug)}
    />
  )
}
