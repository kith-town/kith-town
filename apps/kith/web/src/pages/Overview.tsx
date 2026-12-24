import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useCampaignPlan, type AgendaRow as Row, type CampaignHome } from '../api.ts'
import { meets, useCampaign } from '../campaign.ts'
import { CalledOff, nextOn, silenceIsYes, statusOf } from '../components/AgendaRow.tsx'
import { CampaignConduct } from '../components/CampaignConduct.tsx'
import { GameMarks } from '../components/GameMarks.tsx'
import { Lifecycle } from '../components/Lifecycle.tsx'
import { LinesAndVeils } from '../components/LinesAndVeils.tsx'
import { NextSession } from '../components/NextSession.tsx'
import { Unloaded } from '../components/Notice.tsx'
import { RosterRows } from '../components/Roster.tsx'
import { SuggestionBox } from '../components/Safety.tsx'
import { type Said, SaidNotice, SessionMoves } from '../components/SessionMoves.tsx'
import { ToPage } from '../components/To.tsx'
import { comingDay, onDay, sessionOf, time } from '../format.ts'
import { Markdown } from '../markdown.tsx'
import { useSessionPlan, type SessionPlan } from '../session.ts'
import { RunBy } from './Poster.tsx'
import { LinkRow, NewLink, NewPage, VIS_LABEL } from './Table.tsx'

/** How many sessions after the next one show here: the rest are a tab away. */
const AFTER = 2

const SAID = { in: 'In', maybe: 'Maybe', out: 'Can’t make it' } as const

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
  const about = <About home={home} />
  return (
    <>
      <SaidNotice said={said} />
      {runs && (forming || listing.state === 'HIATUS') ? <Where id={id} /> : null}
      {inIt ? null : about}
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
            <NextSession key={next.sessionId} row={next} campaign={listing.name} within />
          ) : off.length ? null : (
            <p className="muted">
              {forming
                ? 'Sessions go on the calendar once the campaign starts.'
                : listing.state === 'HIATUS'
                  ? 'The campaign is on a break.'
                  : listing.state === 'CONCLUDED'
                    ? 'The campaign has concluded.'
                    : 'Nothing on the calendar yet.'}
            </p>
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
          {runs && !next && listing.state === 'RUNNING' ? (
            <div className="row">
              <Link to="/games/$slug/sessions" params={{ slug: id }} className="btn">
                Add a session
              </Link>
            </div>
          ) : null}
        </div>
      </section>

      <LastTime home={home} />

      <section className="panel">
        <div className="panel-head label">
          <h2>{forming ? 'Signed up so far' : 'Party'}</h2>
          <Link to="/games/$slug/party" params={{ slug: id }}>
            {runs ? 'Manage the party' : 'See the party'}
          </Link>
        </div>
        <RosterRows
          seats={roster}
          said={plan && whatTheySaid(plan)}
          empty={forming ? 'Nobody’s signed up yet.' : 'Nobody’s in the party yet.'}
        />
      </section>

      {next ? <After rows={later} home={home} runs={runs} /> : null}

      <Pages home={home} runs={runs} />
      <Links home={home} runs={runs} />
      {plays ? <LinesAndVeils slug={id} /> : null}
      <CampaignConduct slug={id} />
      {inIt ? <SuggestionBox slug={id} /> : null}
      {inIt ? about : null}
    </>
  )
}

/** Each player's answer to the next session, by their id. */
function whatTheySaid(plan: SessionPlan): ReadonlyMap<string, string> {
  const quiet = plan.quorum.rule === 'unanimous' ? 'No answer, so in' : 'No answer yet'
  return new Map(
    plan.roster.map(seat => [
      seat.userId,
      seat.ghost ? 'Ghost' : seat.intent ? SAID[seat.intent] : seat.onRoster ? quiet : ''
    ])
  )
}

/** Not started, or on a break: the way on from there stands first. */
function Where({ id }: { id: string }) {
  const plan = useCampaignPlan(id)
  return (
    <>
      <Unloaded what="Where it stands" query={plan} />
      {plan.data ? <Lifecycle plan={plan.data} /> : null}
    </>
  )
}

/** The last session somebody wrote up. */
function LastTime({ home }: { home: CampaignHome }) {
  const last = home.past.find(session => session.recaps.length > 0)
  const recap = last?.recaps.at(-1)
  if (!last || !recap) return null
  const name = last.title ?? (last.number === null ? 'A session' : `Session ${last.number}`)
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Last time</h2>
        <Link to="/games/$slug/sessions" params={{ slug: home.listing.id }} hash="past">
          All recaps
        </Link>
      </div>
      <div className="panel-body stack" style={{ gap: 4 }}>
        <p style={{ fontWeight: 600 }}>
          {name}, {onDay(last.startsAt)}
        </p>
        <p className="last-recap">{recap.body}</p>
      </div>
    </section>
  )
}

function After({ rows, home, runs }: { rows: Row[]; home: CampaignHome; runs: boolean }) {
  const slug = home.listing.id
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>After that</h2>
        <Link to="/games/$slug/sessions" params={{ slug }}>
          All sessions
        </Link>
      </div>
      <div className="panel-body">
        {rows.length ? (
          <ul className="plan-list">
            {rows.slice(0, AFTER).map(row => {
              const what = [
                sessionOf(row.title, home.listing.name) ?? row.title,
                time(row.startsAt)
              ]
              const status = statusOf(row)
              const asks = row.canAnswer && !silenceIsYes(row) && row.myIntent === null
              return (
                <li key={row.sessionId}>
                  {runs ? (
                    <Link
                      to="/games/$slug/sessions/$sessionId"
                      params={{ slug, sessionId: row.sessionId }}
                    >
                      <strong>{comingDay(row.startsAt)}</strong>
                    </Link>
                  ) : (
                    <strong>{comingDay(row.startsAt)}</strong>
                  )}
                  <span className="muted">
                    {[
                      what.join(', '),
                      status.tone === 'in' ? null : status.tone ? status.label : null,
                      asks ? 'You haven’t answered' : null
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="muted">Nothing else on the calendar yet.</p>
        )}
      </div>
    </section>
  )
}

function Pages({ home, runs }: { home: CampaignHome; runs: boolean }) {
  const { pages, listing } = home
  if (!pages.length && !runs) return null
  return (
    <section className="panel" id="pages">
      <div className="panel-head label">
        <h2>Pages</h2>
      </div>
      {pages.length === 0 ? (
        <p className="panel-body muted">
          House rules, a recap of the world, anything your players should find again.
        </p>
      ) : null}
      {pages.map(page => (
        <div key={page.slug} className="link-row">
          <ToPage kind="campaign" id={listing.id} slug={page.slug}>
            {page.title}
          </ToPage>
          {runs ? <span className="pill">{VIS_LABEL[page.visibility]}</span> : null}
        </div>
      ))}
      {runs ? <NewPage kind="campaign" id={listing.id} /> : null}
    </section>
  )
}

function Links({ home, runs }: { home: CampaignHome; runs: boolean }) {
  const { links, listing } = home
  if (!links.length && !runs) return null
  return (
    <section className="panel" id="links">
      <h2 className="panel-head label">Links</h2>
      {links.length === 0 ? (
        <p className="panel-body muted">Your map, your rules, wherever you play.</p>
      ) : null}
      {links.map(link => (
        <LinkRow
          key={link.id}
          link={link}
          canEdit={runs}
          removable={!link.id.startsWith('cms:')}
          kind="campaign"
          id={listing.id}
        />
      ))}
      {runs ? <NewLink kind="campaign" id={listing.id} runsCircle={home.canEdit} /> : null}
    </section>
  )
}

/** What it is about: its line, what it plays and who runs it, its sound, and its pitch. */
function About({ home: { listing } }: { home: CampaignHome }) {
  return (
    <section className="stack">
      <h2 className="label">About the campaign</h2>
      {listing.tagline ? <p className="side-tagline">{listing.tagline}</p> : null}
      <GameMarks
        system={listing.system ?? listing.game?.name ?? null}
        lead={listing.lead ? `GM: ${listing.lead.name}` : null}
        soundUrl={listing.soundUrl}
      />
      <p className="row muted" style={{ gap: '4px 18px' }}>
        {meets(listing).join(', ')}
        <RunBy listing={listing} />
      </p>
      {listing.pitch ? (
        <div className="prose">
          <Markdown source={listing.pitch} />
        </div>
      ) : null}
    </section>
  )
}
