import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useCircleGames, useHomes, useMyTables, type Circle, type TableToRun } from '../api.ts'
import { GAME_SITES, type GameSite, useMakeTable } from '../make-on.ts'
import { Button } from '@kithtown/ui/react/button'
import { useCampaignLists } from '../components/CampaignsSide.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { useMissing } from '../missing.tsx'
import { StartCircle, useCirclesIRun } from './CirclePage.tsx'
import { Failed, Unloaded } from '../components/Notice.tsx'
import { bySoonest, type OwnGame, OwnRows } from '../components/GameGrid.tsx'

/** One the hub's lists leave out, such as a test: what is known of it, as they would have it. */
const unlisted = (table: TableToRun): OwnGame => ({
  unlisted: true,
  ...{ slug: table.id, name: table.name, state: table.state, runs: table.runs },
  ...{ kind: 'campaign', url: `/games/${encodeURIComponent(table.id)}`, label: null },
  ...{
    open: false,
    mine: false,
    askedAt: null,
    lead: null,
    next: null,
    players: 0,
    capacity: null
  },
  ...{ tagline: null, pitch: null, imageUrl: null, logoUrl: null, soundUrl: null }
})

/** Campaigns' "You run": the ones you GM, every one in a circle you run, and where a new one is made. */
export function YouRun() {
  const tables = useMyTables()
  const { run: rows = [], everRan } = useCampaignLists()
  const { circles, loaded, error, query } = useCirclesIRun()
  const search = useSearch({ from: '/shell/games' })
  const starting = search.new === true || (loaded && !error && circles.length === 0)
  const listed = useHomes()
  const homes = listed.data?.games ?? []
  const plays = homes.some(g => g.mine)
  const games = rows.map(table => homes.find(g => g.slug === table.id) ?? unlisted(table))
  return (
    <>
      {search.connect ? (
        <Failed>
          That server link expired, or it was somebody else’s. Start again from the circle’s
          settings.
        </Failed>
      ) : null}
      <Unloaded what="Your campaigns" query={tables} />
      {tables.data ? <Unloaded what="When they meet next" query={listed} /> : null}
      {query.data ? null : <Unloaded what="Your circles" query={query} />}
      {tables.isSuccess && rows.length === 0 ? (
        <p className="empty">
          {everRan ? 'The campaigns you ran have concluded.' : 'You don’t run a campaign yet.'}{' '}
          {/* Each says what the form under it does, so neither shows while there is none. */}
          {circles.length && !starting
            ? `Create ${everRan ? 'the next' : 'your first'} one here. `
            : null}
          {plays ? (
            <>
              The ones you play in are under{' '}
              <Link to="/games" search={{ show: 'yours' }}>
                Yours
              </Link>
              .{' '}
            </>
          ) : null}
          {starting && !circles.length ? (
            <>
              Create a circle to start one in
              {plays ? null : (
                <>
                  , or{' '}
                  <Link to="/games" search={{ show: 'others' }}>
                    find one to play in
                  </Link>
                </>
              )}
              .
            </>
          ) : null}
        </p>
      ) : null}
      {games.length ? <OwnRows games={bySoonest(games)} /> : null}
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
    </>
  )
}

/**
 * A new campaign in a circle you run. It starts forming, taking sign-ups, and
 * opens on its Overview; its Settings tab sets how it runs.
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
  const needs = useMissing({ 'make-name': !name.trim() && 'Give it a name.' })
  const navigate = useNavigate()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!needs.ready()) return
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
          } else void navigate({ to: '/games/$slug', params: { slug: id } })
        }
      }
    )
  }
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Create a campaign</h2>
      </div>
      <form className="panel-body stack gap-12" onSubmit={submit}>
        {make.isError ? <Failed>{make.error.message}</Failed> : null}
        {notThere ? (
          <p className="notice" role="status">
            {notThere.refusal}{' '}
            <Link to="/games/$slug" params={{ slug: notThere.id }}>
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
              {...needs.mark('make-name')}
              onChange={e => setName(e.target.value)}
            />
            {needs.say('make-name')}
          </div>
          <div className="field" style={{ flex: '1 1 160px' }}>
            <label htmlFor="make-game">Game system</label>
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
            <label htmlFor="make-also">Also create on</label>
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
          <SubmitButton sending={make.isPending}>Create campaign</SubmitButton>
        </div>
        {games.data?.length === 0 ? (
          <p className="muted small">
            No game systems to pick from yet.{' '}
            <Link to="/circles/$id/games" params={{ id: circleId }}>
              Add the ones you play
            </Link>
          </p>
        ) : null}
        <p className="muted small">
          Only people with your invite link can join. To let anyone sign up, change who can see it
          in Settings. Made on a game site too, it’s yours there as well, linked to this one.
        </p>
      </form>
    </section>
  )
}
