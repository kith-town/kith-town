import { type ReactNode, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { AfterSession } from '@kithtown/ui/kith/react/after-session'
import { useCampaignPlan, type AgendaRow as Row, type CampaignHome } from '../api.ts'
import { meets, untilBack, useCampaign } from '../campaign.ts'
import { AgendaRow, CalledOff, nextOn } from '../components/AgendaRow.tsx'
import { BlockOrReport } from '../components/BlockOrReport.tsx'
import { CampaignConduct } from '../components/CampaignConduct.tsx'
import { HearHow } from '../components/HearHow.tsx'
import { GameMarks } from '../components/GameMarks.tsx'
import { OnABreak } from '../components/Lifecycle.tsx'
import { NextSession } from '../components/NextSession.tsx'
import { Unloaded } from '../components/Notice.tsx'
import { Linked } from '../components/WikiLink.tsx'
import { PlayAgain } from '../components/PlayAgain.tsx'
import { RosterRows } from '../components/Roster.tsx'
import { SessionZeroChecklist } from '../components/SessionZeroChecklist.tsx'
import { type Said, SaidNotice, SessionMoves } from '../components/SessionMoves.tsx'
import { TheirAnswer } from '../components/TheirAnswer.tsx'
import { onDay } from '../format.ts'
import { Markdown } from '../markdown.tsx'
import { useSessionPlan, type SessionPlan } from '../session.ts'
import { RunBy, seatsFree } from './Poster.tsx'
import { LinkRow, NewLink } from './Table.tsx'

/** How many sessions after the next one show here: the rest are a tab away. */
const AFTER = 2

/**
 * A campaign's Overview, what its players open most: the next session with their answer, what
 * happened last, who is in it, two dates more, what the campaign keeps for them, and what it is
 * about last. Its GM has the same, with what they can do about the next one. Somebody not in it
 * reads what it is about first, and is offered nothing that is its players'.
 */
export function Overview() {
  const { home, runs, plays } = useCampaign()
  // Without one, there is no Overview (`CampaignFrame`).
  return home ? <Home home={home} runs={runs} plays={plays} /> : null
}

function Home({ home, runs, plays }: { home: CampaignHome; runs: boolean; plays: boolean }) {
  const { listing, upcoming, roster } = home
  const id = listing.id
  const { next, off, later } = nextOn(upcoming)
  // What each said, and what can be done about it, are for whoever runs it.
  const read = useSessionPlan(runs ? next?.sessionId : undefined)
  const plan = runs && next ? read.data : undefined
  const [said, setSaid] = useState<Said | null>(null)
  const forming = listing.state === 'FORMING'
  const inIt = home.member || runs
  // On a break or over, its own box or its side says so: this one waits for a session.
  const stopped = listing.state === 'HIATUS' || listing.state === 'CONCLUDED'
  const { after } = home
  const about = <About home={home} runs={runs} outsider={!inIt} />
  return (
    <>
      <SaidNotice said={said} />
      {runs && (forming || listing.state === 'HIATUS') ? <Where home={home} /> : null}
      {inIt ? null : about}
      {plays && !runs && listing.state !== 'CONCLUDED' ? <HearHow panel /> : null}
      {after && (after.writeUrl || after.dateUrl) ? (
        <section className="panel">
          <div className="panel-body">
            <AfterSession session={after} />
          </div>
        </section>
      ) : null}
      {/* The side says it, where there is one; a GM's box says a break anywhere. */}
      {stopped && !(runs && listing.state === 'HIATUS') ? (
        <p className="notice narrow-only">
          {listing.state === 'HIATUS'
            ? `This campaign is on a break${untilBack(listing)}.`
            : 'This campaign has concluded.'}
        </p>
      ) : null}
      {runs && listing.state === 'CONCLUDED' ? <PlayAgain id={id} /> : null}
      {stopped && !next && !off.length ? null : (
        <section className="panel">
          <div className="panel-head label">
            <h2>Next session</h2>
            {home.calendarUrl && next ? (
              <a href={home.calendarUrl.replace(/^https?:/, 'webcal:')}>Add to calendar</a>
            ) : null}
          </div>
          <div className="panel-body stack">
            <CalledOff off={off} last={!next} />
            {next ? (
              <NextSession
                key={next.sessionId}
                row={next}
                campaign={listing.name}
                gm={listing.lead?.name}
                within
                outsider={!inIt}
              />
            ) : off.length ? null : (
              <p className="muted">Nothing on the calendar yet.</p>
            )}
            {runs && next ? <Unloaded what="What you can do about it" query={read} /> : null}
            {plan ? (
              <SessionMoves
                key={plan.sessionId}
                plan={plan}
                onChanged={setSaid}
                onCalledOff={gone => setSaid({ plan: gone, words: `${gone.name} is called off.` })}
              />
            ) : null}
            {runs && !next && listing.state === 'RUNNING' && !after?.dateUrl ? (
              <div className="row">
                <Link to="/campaigns/$slug/sessions" params={{ slug: id }} className="btn">
                  Add a session
                </Link>
              </div>
            ) : null}
          </div>
        </section>
      )}

      <LastTime home={home} />

      <section className="panel">
        <div className="panel-head label">
          <h2>Party</h2>
          <Link to="/campaigns/$slug/party" params={{ slug: id }}>
            {runs ? 'Manage the party' : 'See the party'}
          </Link>
        </div>
        <RosterRows
          seats={roster}
          said={plan && whatTheySaid(plan)}
          empty="Nobody’s in the party yet."
        />
      </section>

      {later.length ? <After rows={later} home={home} runs={runs} outsider={!inIt} /> : null}

      <Links home={home} runs={runs} />
      {/* On the Safety tab, for the people in it. */}
      {inIt ? null : <CampaignConduct slug={id} />}
      {inIt ? about : null}
      {runs ? null : <BlockOrReport home={home} />}
    </>
  )
}

/** Each player's answer to the next session, by their id. */
const whatTheySaid = (plan: SessionPlan): ReadonlyMap<string, ReactNode> =>
  new Map(plan.roster.map(who => [who.userId, <TheirAnswer key="said" plan={plan} who={who} />]))

/** Before its regular sessions, or on a break: what there is to do about it stands first. */
function Where({ home }: { home: CampaignHome }) {
  const plan = useCampaignPlan(home.listing.id)
  return (
    <>
      <Unloaded what="Where it stands" query={plan} />
      {plan.data?.state === 'FORMING' ? (
        <SessionZeroChecklist plan={plan.data} home={home} />
      ) : null}
      {plan.data?.state === 'HIATUS' ? <OnABreak plan={plan.data} /> : null}
    </>
  )
}

/** The last session somebody wrote up, in its GM's words where there are any. */
function LastTime({ home }: { home: CampaignHome }) {
  const last = home.past.find(session => session.recaps.length > 0)
  const recap = last?.recaps.filter(one => !one.byPlayer).at(-1) ?? last?.recaps.at(-1)
  if (!last || !recap) return null
  const name = last.title ?? (last.number === null ? 'A session' : `Session ${last.number}`)
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Last time</h2>
        <Link to="/campaigns/$slug/sessions" params={{ slug: home.listing.id }} hash="past">
          All recaps
        </Link>
      </div>
      <div className="panel-body stack gap-4">
        <p style={{ fontWeight: 600 }}>
          {name}, {onDay(last.startsAt)}
        </p>
        <p className="last-recap">
          <Linked text={recap.body} />
        </p>
      </div>
    </section>
  )
}

function After({
  rows,
  home,
  runs,
  outsider
}: {
  rows: Row[]
  home: CampaignHome
  runs: boolean
  outsider: boolean
}) {
  const { id: slug, name } = home.listing
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Upcoming sessions</h2>
        <Link to="/campaigns/$slug/sessions" params={{ slug }}>
          All sessions
        </Link>
      </div>
      {rows.slice(0, AFTER).map(row => (
        <AgendaRow key={row.sessionId} row={row} within={name} opens={runs} outsider={outsider} />
      ))}
    </section>
  )
}

function Links({ home, runs }: { home: CampaignHome; runs: boolean }) {
  const { links, listing } = home
  // The first is added under what the campaign is about.
  if (!links.length) return null
  return (
    <section className="panel" id="links">
      <h2 className="panel-head label">Links</h2>
      {links.map(link => (
        <LinkRow key={link.id} link={link} canEdit={runs} kind="campaign" id={listing.id} />
      ))}
      {runs ? <NewLink kind="campaign" id={listing.id} runsCircle={home.canEdit} /> : null}
    </section>
  )
}

/** What it is about: its line, who runs it, its sound, and its pitch. What it plays and when are beside it, or here where nothing is. */
function About({
  home: { listing, links, canEdit },
  runs,
  outsider
}: {
  home: CampaignHome
  runs: boolean
  outsider: boolean
}) {
  const { tagline, lead, soundUrl, pitch, circle } = listing
  const facts = [listing.system, ...meets(listing)].filter(Boolean)
  const says = Boolean(
    tagline || lead || soundUrl || pitch || (circle.id !== 'kith' && circle.name)
  )
  const firstLink = runs && !links.length
  const free = outsider ? seatsFree(listing) : null
  if (!says && !facts.length && !firstLink && !free) return null
  return (
    <section className={says || firstLink || free ? 'panel' : 'panel narrow-only'}>
      <h2 className="panel-head label">About the campaign</h2>
      <div className="panel-body">
        {free ? <p className="when">{free}</p> : null}
        {tagline ? <p className="side-tagline">{tagline}</p> : null}
        <GameMarks system={null} lead={lead ? `GM: ${lead.name}` : null} soundUrl={soundUrl} />
        {facts.length ? <p className="muted narrow-only">{facts.join(', ')}</p> : null}
        <RunBy listing={listing} />
        {pitch ? (
          <div className="prose">
            <Markdown source={pitch} />
          </div>
        ) : null}
      </div>
      {firstLink ? <NewLink kind="campaign" id={listing.id} runsCircle={canEdit} /> : null}
    </section>
  )
}
