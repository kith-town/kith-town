import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { type AgendaRow as Row, useAgenda, useHomes } from '../api.ts'
import { SITE_COPY } from '../../../src/site-copy.ts'
import { GameCard } from './Games.tsx'
import { CalledOff, nextOn, statusOf } from '../components/AgendaRow.tsx'
import { NextSession } from '../components/NextSession.tsx'
import { NewHere, useNewHere } from '../components/NewHere.tsx'
import { ToTable } from '../components/To.tsx'
import { cardArt } from '../art.ts'
import { sessionOf, stamp } from '../format.ts'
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
  // Yours first, then the rest in the hub's order.
  const mine = games.filter(g => g.mine)
  const shown = [...mine, ...games.filter(g => !g.mine)].slice(0, 6)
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
      over={next ? <span className="halves-back">Your next session</span> : null}
      name={
        !next ? (
          SITE_COPY.home.title
        ) : (
          <Named of="home-name">
            {next.campaignId ? (
              <ToTable kind="campaign" id={next.campaignId} className="title-link">
                {campaignOf(next)?.name ?? next.title}
              </ToTable>
            ) : (
              next.title
            )}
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
                <NextSession row={next} campaign={campaignOf(next)?.name} />
              </div>
            </section>
          ) : (
            <p className="side-line">
              {coming.data
                ? 'Nothing on your calendar.'
                : 'Kith.town couldn’t load your calendar just now.'}
            </p>
          )}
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
              <Link to="/games" style={{ fontSize: 13 }}>
                All campaigns
              </Link>
            </div>
            {/* A failed refresh keeps what is already here: the error shows only when there is nothing else to. */}
            {games.length === 0 ? (
              homes.data ? (
                <p className="empty">No campaigns you can see yet.</p>
              ) : (
                <Unloaded what="Your campaigns" query={homes} />
              )
            ) : (
              <div className="grid">
                {shown.map(game => (
                  <GameCard key={`${game.kind}:${game.slug}`} game={game} />
                ))}
              </div>
            )}
          </section>
        )}

        {later.length > 0 ? (
          <section className="stack">
            <div className="section-head">
              <h2 className="label">After that</h2>
              <Link to="/agenda" style={{ fontSize: 13 }}>
                Agenda
              </Link>
            </div>
            <div className="panel">
              {later.slice(0, 5).map(row => (
                <LaterRow key={row.sessionId} row={row} campaign={campaignOf(row)?.name} />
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
      over={free ? null : <span className="halves-back">Your next session</span>}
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

function LaterRow({ row, campaign }: { row: Row; campaign: string | undefined }) {
  const session = campaign ? sessionOf(row.title, campaign) : null
  const status = statusOf(row)
  return (
    <div className={`panel-row${row.inJeopardy ? ' jeopardy' : ''}`} style={{ minHeight: 48 }}>
      <span className="num" style={{ width: 190, fontSize: 14 }}>
        {stamp(row.startsAt)}
      </span>
      <span style={{ flex: '1 1 240px' }}>
        {row.campaignId ? (
          <ToTable
            kind="campaign"
            id={row.campaignId}
            className="title-link"
            style={{ fontWeight: 600 }}
          >
            {session ? campaign : row.title}
          </ToTable>
        ) : (
          <span style={{ fontWeight: 600 }}>{session ? campaign : row.title}</span>
        )}
        {session ? <span className="muted"> {session}</span> : null}
      </span>
      <span className={`pill ${status.tone}`}>{status.label}</span>
    </div>
  )
}
