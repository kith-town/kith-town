import { shownZone } from '../zone.ts'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useState } from 'react'
import { SITE_COPY } from '../../../src/site-copy.ts'
import { useGames, useHomes, useMe, type CatalogEntry, type GameSummary } from '../api.ts'
import { CatalogEditor } from '../components/CatalogEditor.tsx'
import { cardArt } from '../art.ts'
import { Ghosts } from '../components/Ghosts.tsx'
import { useTogether } from '../together.ts'
import { signInHref } from '../signin.ts'
import { Button } from '@kithtown/ui/react/button'
import { CampaignCard } from '@kithtown/ui/kith/react/campaign-card'
import { SplitPage } from '../components/SplitPage.tsx'
import { SideNav } from '../components/SideNav.tsx'
import { Unloaded } from '../components/Notice.tsx'

const STATE_LABEL: Record<string, string> = {
  FORMING: 'Forming',
  RUNNING: 'Running',
  HIATUS: 'On a break',
  CONCLUDED: 'Concluded',
  SEATING: 'Taking seats',
  PROPOSED: 'Date set',
  LOCKED: 'Table set',
  IDLE: 'Between days'
}

const idOf = (title: string) => title.toLowerCase().replace(/ /g, '-')

/** The hub: every game we run, each one a door to its home base. */
export function Games() {
  const me = useMe().data
  const homes = useHomes()
  const together = useTogether()
  const copy = SITE_COPY.games
  const { gone } = useSearch({ from: '/shell/games' })
  const all = homes.data?.games ?? []
  const live = all.filter(g => g.state !== 'CONCLUDED')
  const groups: [string, GameSummary[]][] = [
    ['Yours', live.filter(g => g.mine)],
    [live.some(g => g.mine) ? 'The rest' : 'On now', live.filter(g => !g.mine)],
    ['Concluded', all.filter(g => g.state === 'CONCLUDED')]
  ]
  const held = groups.filter(([, list]) => list.length > 0)

  return (
    <SplitPage
      name={copy.title}
      sideLabel="Which campaigns"
      side={
        <>
          <p className="side-line">The ones you’re in, and any others you can see.</p>
          {held.length > 1 ? (
            <SideNav label="On this page">
              {held.map(([title, list]) => (
                <a key={title} href={`#${idOf(title)}`}>
                  {title} <span className="num">{list.length}</span>
                </a>
              ))}
            </SideNav>
          ) : null}
        </>
      }
      actions={me?.signedIn ? <Button href="/tables">Run a campaign</Button> : null}
    >
      <div className="stack halves-main" {...together}>
        <Ghosts when={together} of="cards" />
        {gone ? (
          // The same words whether it is private, deleted or mistyped, so nobody learns of one by trying.
          <p className="notice" role="status">
            That page isn’t here, or only a campaign’s players can see it. If you should be in it,
            ask the GM for an invite link.
          </p>
        ) : null}
        <Unloaded what="The campaigns" query={homes} />
        {homes.isSuccess && all.length === 0 ? (
          <p className="empty">
            No campaigns you can see yet.{' '}
            {me && !me.signedIn ? (
              <>
                Most campaigns show to the people in them, so <a href={signInHref()}>sign in</a>.
              </>
            ) : null}
          </p>
        ) : null}
        {held.map(([title, list]) => (
          <section key={title} id={idOf(title)} className="stack" style={{ gap: 16 }}>
            <h2 className="label">{title}</h2>
            <div className="grid">
              {list.map(game => (
                <GameCard key={`${game.kind}:${game.slug}`} game={game} />
              ))}
            </div>
          </section>
        ))}
        {me?.signedIn && me.organiser ? <Catalog /> : null}
      </div>
    </SplitPage>
  )
}

/**
 * Organisers only: every system and board game Kith knows, home base or not,
 * so a summary or cover can be set before the first day is on the calendar.
 */
function Catalog() {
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

/** A campaign as the same card the front page shows, with its GM and whether you are in it. */
export function GameCard({ game }: { game: GameSummary }) {
  const navigate = useNavigate()
  const open = (event: MouseEvent) => {
    // A plain press stays in the app; anything else (a new tab, a copied link) is the browser's.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return
    event.preventDefault()
    void navigate({ to: '/games/$slug', params: { slug: game.slug } })
  }
  return (
    <CampaignCard
      campaign={{
        slug: game.slug,
        name: game.name,
        state: game.state === 'FORMING' ? 'FORMING' : 'RUNNING',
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
        mine: game.mine
      }}
      runningLabel={STATE_LABEL[game.state] ?? game.state.toLowerCase()}
      formingLabel="Forming"
      byLabel=""
      nextLabel="Next"
      timeZone={shownZone()}
      onClick={open}
    />
  )
}
