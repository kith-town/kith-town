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
import { SplitBlank, SplitPage } from '../components/SplitPage.tsx'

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

  // What leads the page depends on both answers, so nothing is drawn to move out of its way.
  if (coming.isPending || homes.isPending || newHere === undefined) return <SplitBlank />

  return (
    <SplitPage
      over={next ? <span className="halves-back">Your next session</span> : null}
      name={
        !next ? (
          SITE_COPY.home.title
        ) : next.campaignId ? (
          <ToTable kind="campaign" id={next.campaignId} className="title-link">
            {campaignOf(next)?.name ?? next.title}
          </ToTable>
        ) : (
          next.title
        )
      }
      sideLabel="What is next"
      side={
        <>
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
        </>
      }
    >
      <div className="stack halves-main">
        {newHere ? <NewHere who={newHere} /> : null}
        {coming.isError && !coming.data ? (
          <p className="notice error">{coming.error.message}</p>
        ) : null}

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
              homes.isError ? (
                <p className="notice error">{homes.error.message}</p>
              ) : (
                <p className="empty">No campaigns you can see yet.</p>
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
          <p className="notice error" role="alert">
            <Refused error={intent.error} />
          </p>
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
