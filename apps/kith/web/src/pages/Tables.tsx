import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useCircleGames, useHomes, useMyTables, type Circle, type TableToRun } from '../api.ts'
import { GAME_SITES, type GameSite, useMakeTable } from '../make-on.ts'
import { Button } from '@kithtown/ui/react/button'
import { cardArt } from '../art.ts'
import { CampaignThumb } from '../components/CampaignThumb.tsx'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { useTogether } from '../together.ts'
import { StartCircle, useCirclesIRun } from './CirclePage.tsx'

const STATE: Record<TableToRun['state'], string> = {
  RUNNING: 'Running',
  FORMING: 'Forming',
  HIATUS: 'On a break',
  CONCLUDED: 'Concluded'
}

/**
 * The dashboard's Tables: every table you may run, the ones you GM and every
 * table in a circle you run. Each opens to its own tabs, starting with what its
 * page says about it.
 */
export function Tables() {
  const tables = useMyTables()
  const rows = tables.data ?? []
  const { circles, loaded, error } = useCirclesIRun()
  const search = useSearch({ from: '/shell/dashboard/tables' })
  const starting = search.new === true || (loaded && !error && circles.length === 0)
  const homes = useHomes().data?.games ?? []
  const plays = homes.some(g => g.mine)
  const together = useTogether()
  const artOf = (id: string) => cardArt(homes.find(g => g.slug === id)?.imageUrl ?? null)
  return (
    <div className="stack halves-main" {...together}>
      <h1 className="visually-hidden">Campaigns you run</h1>
      {search.connect ? (
        <p className="notice error" role="alert">
          That server link expired, or it was somebody else’s. Start again from the circle’s
          settings.
        </p>
      ) : null}
      {tables.error || error ? (
        <div className="notice error">
          <p>{(tables.error ?? error)?.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {tables.isSuccess && rows.length === 0 ? (
        <p className="empty">
          You don’t run a campaign yet.{' '}
          {/* Each says what the form under it does, so neither shows while there is none. */}
          {circles.length && !starting ? 'Make your first one here. ' : null}
          {plays ? (
            <>
              The ones you play in are under <Link to="/games">Campaigns</Link>.{' '}
            </>
          ) : null}
          {starting && !circles.length ? (
            <>
              Start a circle to make one
              {plays ? null : (
                <>
                  , or <Link to="/games">find one to play in</Link>
                </>
              )}
              .
            </>
          ) : null}
        </p>
      ) : null}
      {rows.length ? (
        <ul className="table-list">
          {rows.map(table => (
            <li key={table.id}>
              <Link to="/tables/$id" params={{ id: table.id }}>
                <CampaignThumb url={artOf(table.id)} />
                <span className="table-list-words">
                  <span className="table-list-name">{table.name}</span>
                  <span className="muted">
                    {STATE[table.state]} · {table.runs ? 'You run it' : 'In your circle'}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {starting ? <StartCircle /> : null}
      {/* Keyed by the circle asked for, so one just started is the one picked. */}
      {circles.length && !starting ? (
        <MakeTable key={search.circle} circles={circles} asked={search.circle} />
      ) : null}
      {circles.length === 1 ? (
        <div className="row">
          <Button href={`/circles/${encodeURIComponent(circles[0]!.id)}/settings`}>
            Circle settings
          </Button>
        </div>
      ) : null}
      {circles.length > 1 ? (
        <section className="panel">
          <h2 className="panel-head label">Circle settings</h2>
          <ul className="panel-body people-list">
            {circles.map(circle => (
              <li key={circle.id}>
                <Link to="/circles/$id/settings" params={{ id: circle.id }}>
                  {circle.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

/**
 * A new table in a circle you run. It starts forming, taking sign-ups, and
 * opens on its Sessions tab, where it is started; its Settings tab sets how it runs.
 */
function MakeTable({ circles, asked }: { circles: Circle[]; asked: string | undefined }) {
  const [picked, setCircleId] = useState(asked ?? circles[0]!.id)
  // The list can change under the form (a refetch, a circle no longer yours):
  // a pick that has gone falls back to the first circle still on it.
  const circleId = circles.some(c => c.id === picked) ? picked : circles[0]!.id
  const [name, setName] = useState('')
  const [pickedGame, setGameId] = useState('')
  const games = useCircleGames(circleId)
  // A game is kept only while it is one of the shown circle's games, so one
  // picked in a circle that has since left the list goes with it.
  const gameId = (games.data ?? []).some(g => g.id === pickedGame) ? pickedGame : ''
  const [alsoOn, setAlsoOn] = useState<GameSite | ''>('')
  /** A table made here that its game site refused or couldn't be reached for: said, not skipped past. */
  const [notThere, setNotThere] = useState<{ id: string; refusal: string } | null>(null)
  const make = useMakeTable(circleId)
  const navigate = useNavigate()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    setNotThere(null)
    make.mutate(
      { name: name.trim(), ...(gameId ? { gameId } : {}), ...(alsoOn ? { alsoOn } : {}) },
      {
        onSuccess: ({ id, also }) => {
          if (also && 'refusal' in also) {
            // Made here: the form is cleared, so making it again can't make a second table.
            setNotThere({ id, refusal: also.refusal })
            setName('')
            setAlsoOn('')
          } else void navigate({ to: '/tables/$id', params: { id } })
        }
      }
    )
  }
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Make a campaign</h2>
      </div>
      <form className="panel-body stack" style={{ gap: 12 }} onSubmit={submit}>
        {make.isError ? (
          <p className="notice error" role="alert">
            {make.error.message}
          </p>
        ) : null}
        {notThere ? (
          <p className="notice" role="status">
            {notThere.refusal}{' '}
            <Link to="/tables/$id" params={{ id: notThere.id }}>
              Open the campaign
            </Link>
          </p>
        ) : null}
        <div className="row" style={{ alignItems: 'flex-end' }}>
          {circles.length > 1 ? (
            <div className="field" style={{ flex: '1 1 160px' }}>
              <label htmlFor="make-circle">Circle</label>
              <select
                id="make-circle"
                value={circleId}
                onChange={e => {
                  setCircleId(e.target.value)
                  setGameId('')
                }}
              >
                {circles.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="field" style={{ flex: '2 1 220px' }}>
            <label htmlFor="make-name">Name</label>
            <input
              id="make-name"
              value={name}
              maxLength={100}
              onChange={e => setName(e.target.value)}
            />
          </div>
          <div className="field" style={{ flex: '1 1 160px' }}>
            <label htmlFor="make-game">Game</label>
            <select id="make-game" value={gameId} onChange={e => setGameId(e.target.value)}>
              <option value="">Not yet</option>
              {(games.data ?? []).map(g => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ flex: '1 1 160px' }}>
            <label htmlFor="make-also">Also make it on</label>
            <select
              id="make-also"
              value={alsoOn}
              onChange={e => setAlsoOn(e.target.value as GameSite | '')}
            >
              <option value="">Kith.town only</option>
              {GAME_SITES.map(site => (
                <option key={site.id} value={site.id}>
                  {site.name}
                </option>
              ))}
            </select>
          </div>
          <SubmitButton sending={make.isPending} disabled={!name.trim()}>
            Make it
          </SubmitButton>
        </div>
        {games.data?.length === 0 ? (
          <p className="muted" style={{ fontSize: 13 }}>
            No games to pick from yet.{' '}
            <Link to="/circles/$id/games" params={{ id: circleId }}>
              Add the ones you play
            </Link>
          </p>
        ) : null}
        <p className="muted" style={{ fontSize: 13 }}>
          Only people with your invite link can join. To let anyone sign up, change who can see it
          in Settings. Start it from its Sessions tab. Made on a game site too, it’s yours there as
          well, linked to this one.
        </p>
      </form>
    </section>
  )
}
