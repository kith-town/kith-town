import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { type AgendaRow as Row, useAgenda, useHomes } from '../api.ts'
import { SITE_COPY } from '../../../src/site-copy.ts'
import { GameGrid, bySoonest } from '../components/GameGrid.tsx'
import { AgendaRow, CalledOff, nextOn } from '../components/AgendaRow.tsx'
import { Asked } from '../components/Asked.tsx'
import { NextSession } from '../components/NextSession.tsx'
import { NewHere, useNewHere } from '../components/NewHere.tsx'
import { ToTable } from '../components/To.tsx'
import { cardArt } from '../art.ts'
import { dayAndTime } from '../format.ts'
import { SplitPage } from '../components/SplitPage.tsx'
import { GhostMain, GhostName, Named, SideParts } from '../components/Ghosts.tsx'
import { Unloaded } from '../components/Notice.tsx'
import { keepFree, wasFree } from '../was-signed-in.ts'

/** The signed-in front page: your next session first, then your campaigns and what else is on. */
export function Home() {
  const homes = useHomes()
  const coming = useAgenda('mine')
  const newHere = useNewHere()
  const games = (homes.data?.games ?? []).filter(g => g.state !== 'CONCLUDED')
  // Yours first, the soonest to meet at the top, then the rest in the hub's order.
  const mine = bySoonest(games.filter(g => g.mine))
  const rest = games.filter(g => !g.mine)
  const asked = rest.filter(g => g.askedAt)
  const shown = [...mine, ...asked, ...rest.filter(g => !g.askedAt)].slice(0, 6)
  const { next, off, later } = nextOn(coming.data?.rows ?? [])
  const campaignOf = (row: Row) => games.find(g => g.slug === row.campaignId)

  const known = coming.data !== undefined
  useEffect(() => {
    if (known) keepFree(!next)
  }, [known, next])

  // What leads the page depends on both answers, so until then its room is only held.
  if (coming.isPending || homes.isPending || newHere === undefined) return <HomeBlank />

  return (
    <SplitPage
      over={
        next ? (
          next.campaignId ? (
            <ToTable kind="campaign" id={next.campaignId} className="halves-back">
              <Named of="home-over">{campaignOf(next)?.name ?? next.title}</Named>
            </ToTable>
          ) : (
            <span className="halves-back">
              <Named of="home-over">{next.title}</Named>
            </span>
          )
        ) : null
      }
      name={
        !next ? (
          SITE_COPY.home.title
        ) : (
          <Named of="home-name">
            <span className="one-line">{dayAndTime(next.startsAt)}</span>
          </Named>
        )
      }
      sideLabel="What is next"
      side={
        <SideParts of={next ? 'home' : 'home-free'} waiting={false}>
          <CalledOff off={off} last={!next} named />
          {next ? (
            <section className="next-session">
              <NextArt url={cardArt(campaignOf(next)?.imageUrl ?? null)} />
              <div className="side-box">
                <NextSession
                  row={next}
                  campaign={campaignOf(next)?.name}
                  gm={campaignOf(next)?.lead?.name}
                  titled
                />
              </div>
            </section>
          ) : asked.length ? null : (
            <p className="side-line">
              {coming.data
                ? 'Nothing on your calendar.'
                : 'Kith.town couldn’t load your calendar just now.'}
            </p>
          )}
          {asked.map(game => (
            <Asked key={game.slug} game={game} />
          ))}
        </SideParts>
      }
    >
      <div className="stack halves-main">
        {newHere ? <NewHere who={newHere} /> : null}
        {coming.data ? null : <Unloaded what="Your sessions" query={coming} />}

        {newHere && games.length === 0 ? null : (
          <section className="stack">
            <div className="section-head">
              <h2 className="label">
                {mine.length === 0
                  ? 'Campaigns'
                  : shown.every(g => g.mine)
                    ? 'Your campaigns'
                    : 'Your campaigns and the rest'}
              </h2>
              <Link to="/games">All campaigns</Link>
            </div>
            {/* A failed refresh keeps what is already here: the error shows only when there is nothing else to. */}
            {games.length === 0 ? (
              homes.data ? (
                <p className="empty">No campaigns you can see yet.</p>
              ) : (
                <Unloaded what="Your campaigns" query={homes} />
              )
            ) : (
              <GameGrid games={shown} />
            )}
          </section>
        )}

        {later.length > 0 ? (
          <section className="stack">
            <div className="section-head">
              <h2 className="label">Upcoming sessions</h2>
              <Link to="/agenda">Agenda</Link>
            </div>
            <div className="panel">
              {later.slice(0, 5).map(row => (
                <AgendaRow key={row.sessionId} row={row} />
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </SplitPage>
  )
}

/** Home before its answers: the room your next session will take, if it had one last time, then your campaigns'. */
export function HomeBlank() {
  const [free] = useState(wasFree)
  return (
    <SplitPage
      over={
        free ? null : (
          <span className="halves-back">
            <GhostName of="home-over" />
          </span>
        )
      }
      name={free ? SITE_COPY.home.title : <GhostName of="home-name" />}
      sideLabel="What is next"
      side={<SideParts of={free ? 'home-free' : 'home'} waiting />}
    >
      <GhostMain of="cards" />
    </SplitPage>
  )
}

const NextArt = ({ url }: { url: string | null }) =>
  url ? <img className="side-art" src={url} alt="" /> : null
