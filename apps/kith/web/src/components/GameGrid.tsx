import { useNavigate } from '@tanstack/react-router'
import type { CampaignCardData } from '@kithtown/ui/kith/campaign-card'
import { CampaignCard } from '@kithtown/ui/kith/react/campaign-card'
import { CampaignRow } from '@kithtown/ui/kith/react/campaign-row'
import type { GameSummary } from '../api.ts'
import { cardArt } from '../art.ts'
import { shownZone } from '../zone.ts'

/** A plain press stays in the app; anything else (a new tab, a copied link) is the browser's. */
export function useOpenGame(slug: string) {
  const navigate = useNavigate()
  return (event: MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return
    event.preventDefault()
    void navigate({ to: '/campaigns/$slug', params: { slug } })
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
  url: `/campaigns/${encodeURIComponent(game.slug)}`,
  imageUrl: cardArt(game.imageUrl),
  logoUrl: game.logoUrl,
  next: game.next,
  played: game.played ?? undefined,
  players: game.players,
  capacity: game.capacity,
  lead: game.lead?.name ?? null,
  asked: Boolean(game.askedAt)
})

/** What a card's name is as a heading: a list right under the page's name has nothing between. */
type Level = 2 | 3

/** A campaign you aren't in, as the same card the front page shows, with its GM. */
function GameCard({ game, level }: { game: GameSummary; level: Level }) {
  return (
    <CampaignCard
      headingLevel={level}
      campaign={cardOf(game)}
      byLabel=""
      nextLabel="Next"
      timeZone={shownZone()}
      onClick={useOpenGame(game.slug)}
    />
  )
}

/** `unlisted`: its schedule isn't known here, so its row claims none. */
export type OwnGame = GameSummary & { unlisted?: true }

/** A campaign you are in, as one row: its name, when it meets next, its system and its seats. */
function OwnRow({ game, level }: { game: OwnGame; level: Level }) {
  return (
    <CampaignRow
      {...(game.unlisted ? { runningLabel: 'Running' } : {})}
      headingLevel={level}
      campaign={{ ...cardOf(game), mine: true, ...(game.runs ? { role: 'gm' as const } : {}) }}
      timeZone={shownZone()}
      onClick={useOpenGame(game.slug)}
    />
  )
}

/** Yours, the soonest to meet first and those with nothing on the calendar last. */
export const bySoonest = (games: OwnGame[]) =>
  [...games].sort(
    (a, b) => (a.next ?? Number.POSITIVE_INFINITY) - (b.next ?? Number.POSITIVE_INFINITY)
  )

/** Campaigns you have to do with, a row each. */
export const OwnRows = ({ games, level = 3 }: { games: OwnGame[]; level?: Level }) => (
  <div className="grid own-campaigns">
    {games.map(game => (
      <OwnRow key={game.slug} game={game} level={level} />
    ))}
  </div>
)

/** Campaigns: yours as rows, then the rest as cards. */
export function GameGrid({ games, level = 3 }: { games: GameSummary[]; level?: Level }) {
  const mine = games.filter(game => game.mine)
  const rest = games.filter(game => !game.mine)
  return (
    <>
      {mine.length ? <OwnRows games={mine} level={level} /> : null}
      {rest.length ? (
        <div className="grid">
          {rest.map(game => (
            <GameCard key={game.slug} game={game} level={level} />
          ))}
        </div>
      ) : null}
    </>
  )
}
