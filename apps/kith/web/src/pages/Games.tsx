import { shownZone } from '../zone.ts'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useState } from 'react'
import { SITE_COPY } from '../../../src/site-copy.ts'
import { useGames, useHomes, useMe, type CatalogEntry, type GameSummary } from '../api.ts'
import { CatalogEditor } from '../components/CatalogEditor.tsx'
import { cardArt } from '../art.ts'
import { CampaignsSide, useCampaignLists } from '../components/CampaignsSide.tsx'
import { GhostMain, Ghosts } from '../components/Ghosts.tsx'
import { useTogether } from '../together.ts'
import { Button } from '@kithtown/ui/react/button'
import type { CampaignCardData } from '@kithtown/ui/kith/campaign-card'
import { CampaignCard } from '@kithtown/ui/kith/react/campaign-card'
import { CampaignRow } from '@kithtown/ui/kith/react/campaign-row'
import { SplitPage } from '../components/SplitPage.tsx'
import { Unloaded } from '../components/Notice.tsx'
import type { Show } from '../router.tsx'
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
  const { gone, show: asked } = useSearch({ from: '/shell/games' })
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
        {show === 'run' ? <Catalog /> : null}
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
  <Link to="/games" search={{ show: 'run' }} className="btn">
    Run a campaign
  </Link>
)

/**
 * Organisers only: every system and board game Kith knows, home base or not,
 * so a summary or cover can be set before the first day is on the calendar.
 */
function Catalog() {
  const me = useMe().data
  const organiser = me?.signedIn === true && me.organiser
  return organiser ? <EveryGame /> : null
}

function EveryGame() {
  const games = useGames().data?.games ?? []
  if (games.length === 0) return null
  return (
    <section className="stack" style={{ gap: 16 }}>
      <h2 className="label">Every game Kith.town knows</h2>
      <div className="panel">
        {games.map(game => (
          <CatalogRow key={game.id} game={game} />
        ))}
      </div>
    </section>
  )
}

function CatalogRow({ game }: { game: CatalogEntry }) {
  const [editing, setEditing] = useState(false)
  return (
    <div className="panel-row" style={{ flexWrap: 'wrap' }}>
      <span className="label" style={{ width: 90 }}>
        {game.category === 'board' ? 'Board game' : 'TTRPG'}
      </span>
      <span style={{ flex: '1 1 200px', fontWeight: 600 }}>{game.name}</span>
      {editing ? null : (
        <Button size="sm" label={`Edit ${game.name}`} onClick={() => setEditing(true)}>
          Edit
        </Button>
      )}
      {editing ? (
        <div style={{ flex: '1 1 100%' }}>
          <CatalogEditor game={game} done={() => setEditing(false)} />
        </div>
      ) : null}
    </div>
  )
}

/** A plain press stays in the app; anything else (a new tab, a copied link) is the browser's. */
export function useOpenGame(slug: string) {
  const navigate = useNavigate()
  return (event: MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return
    event.preventDefault()
    void navigate({ to: '/games/$slug', params: { slug } })
  }
}

/** A campaign as the kit's card and row take it. */
const cardOf = (game: GameSummary): CampaignCardData => ({
  slug: game.slug,
  name: game.name,
  state: game.state === 'FORMING' || game.state === 'HIATUS' ? game.state : 'RUNNING',
  concluded: game.state === 'CONCLUDED',
  open: game.open,
  system: game.label,
  tagline: game.tagline,
  url: `/games/${encodeURIComponent(game.slug)}`,
  imageUrl: cardArt(game.imageUrl),
  logoUrl: game.logoUrl,
  next: game.next,
  players: game.players,
  capacity: game.capacity,
  lead: game.lead?.name ?? null,
  asked: Boolean(game.askedAt)
})

/** A campaign you aren't in, as the same card the front page shows, with its GM. */
function GameCard({ game }: { game: GameSummary }) {
  return (
    <CampaignCard
      campaign={cardOf(game)}
      byLabel=""
      nextLabel="Next"
      timeZone={shownZone()}
      onClick={useOpenGame(game.slug)}
    />
  )
}

/** A campaign you are in, as one row: its name, when it meets next, its system and its seats. */
function OwnRow({ game }: { game: GameSummary }) {
  return (
    <CampaignRow
      campaign={{ ...cardOf(game), mine: true, ...(game.runs ? { role: 'gm' as const } : {}) }}
      timeZone={shownZone()}
      onClick={useOpenGame(game.slug)}
    />
  )
}

/** Yours, the soonest to meet first and those with nothing on the calendar last. */
export const bySoonest = (games: GameSummary[]) =>
  [...games].sort(
    (a, b) => (a.next ?? Number.POSITIVE_INFINITY) - (b.next ?? Number.POSITIVE_INFINITY)
  )

/** Campaigns: yours as rows, then the rest as cards. */
export function GameGrid({ games }: { games: GameSummary[] }) {
  const mine = games.filter(game => game.mine)
  const rest = games.filter(game => !game.mine)
  return (
    <>
      {mine.length ? (
        <div className="grid own-campaigns">
          {mine.map(game => (
            <OwnRow key={game.slug} game={game} />
          ))}
        </div>
      ) : null}
      {rest.length ? (
        <div className="grid">
          {rest.map(game => (
            <GameCard key={game.slug} game={game} />
          ))}
        </div>
      ) : null}
    </>
  )
}
