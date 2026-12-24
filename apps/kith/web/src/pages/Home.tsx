import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { type AgendaRow as Row, useAgenda, useHomes, useIntent } from '../api.ts'
import { SITE_COPY } from '../../../src/site-copy.ts'
import { GameCard } from './Games.tsx'
import {
  Answers,
  NOT_PLAYING,
  CalledOff,
  comingLine,
  countedTally,
  holdLine,
  nextOn,
  silenceIsYes,
  statusOf,
  takesAnswers
} from '../components/AgendaRow.tsx'
import { NewHere, useNewHere } from '../components/NewHere.tsx'
import { Refused } from '../components/Refused.tsx'
import { TallySquares } from '../components/Squares.tsx'
import { ToTable } from '../components/To.tsx'
import { cardArt } from '../art.ts'
import { dayAndTime, sessionOf, stamp } from '../format.ts'
import { SplitPage } from '../components/SplitPage.tsx'
import { GhostMain, GhostName, Named, SideParts } from '../components/Ghosts.tsx'
import { Failed, Unloaded } from '../components/Notice.tsx'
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
            <NextSession
              row={next}
              campaign={campaignOf(next)?.name}
              art={cardArt(campaignOf(next)?.imageUrl ?? null)}
            />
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
                See every campaign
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
                See the full agenda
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

/** Your next session, in the side under its name: when, who is coming, and your own answer. */
function NextSession({
  row,
  campaign,
  art
}: {
  row: Row
  campaign: string | undefined
  art: string | null
}) {
  const intent = useIntent()
  const status = statusOf(row)
  const session = campaign ? sessionOf(row.title, campaign) : null
  const where = [session, row.location].filter(Boolean).join(', ')
  const silenceIsIn = silenceIsYes(row)
  const held = holdLine(row)
  const tally = countedTally(row)
  const count = [
    `${tally.in} in`,
    tally.maybe ? `${tally.maybe} maybe` : null,
    tally.out ? `${tally.out} out` : null,
    tally.noReply ? `${tally.noReply} to answer` : null
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <section className="next-session">
      {art ? <img className="side-art" src={art} alt="" /> : null}
      <div className="side-box">
        <div>
          <p className="when">{dayAndTime(row.startsAt)}</p>
          {where || row.role === 'gm' ? (
            <p className="muted">
              {where}
              {where && row.role === 'gm' ? <span aria-hidden="true"> · </span> : null}
              {row.role === 'gm' ? <span className="gm-word">You run it</span> : null}
            </p>
          ) : null}
        </div>
        <div className="row" style={{ gap: 10 }}>
          <TallySquares tally={tally} />
          <span aria-hidden="true">{(silenceIsIn && comingLine(row)) || count}</span>
          {status.tone ? <span className={`pill ${status.tone}`}>{status.label}</span> : null}
        </div>
        {/* Beside the button, so what pressing it says moves nothing below. */}
        {held || (row.canAnswer && takesAnswers(row)) ? (
          <div className="row" style={{ gap: 12 }}>
            {row.canAnswer && takesAnswers(row) ? (
              <Answers row={row} intent={intent} simple={silenceIsIn} size="md" />
            ) : null}
            {held ? <p className="muted">{held}</p> : null}
          </div>
        ) : null}
        {row.ghost && row.state !== 'CANCELLED' ? <p className="muted">{NOT_PLAYING}</p> : null}
        {intent.error ? (
          <Failed>
            <Refused error={intent.error} />
          </Failed>
        ) : null}
      </div>
    </section>
  )
}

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
