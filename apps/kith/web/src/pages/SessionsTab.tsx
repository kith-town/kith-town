import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  useCampaignPlan,
  useCampaignRecord,
  type AgendaRow as Row,
  type CampaignHome
} from '../api.ts'
import { useCampaign } from '../campaign.ts'
import { AddSession } from '../components/AddSession.tsx'
import { AgendaRow } from '../components/AgendaRow.tsx'
import { ComingUp } from '../components/ComingUp.tsx'
import { Unloaded } from '../components/Notice.tsx'
import { OpenPolls } from '../components/OpenPolls.tsx'
import { PastSessions } from '../components/PastSessions.tsx'
import { SaidNotice, type Said } from '../components/SessionMoves.tsx'
import { comingDay, dayHeading, dayOf, inDays, sessionOf } from '../format.ts'
import { useSessionPlan } from '../session.ts'
import { SessionBody } from './SessionTab.tsx'

/** A campaign's Sessions tab: every one still to come, with your answer, and every one played. */
export function SessionsTab() {
  const { slug, home, runs } = useCampaign()
  if (runs) return <Run key={slug} id={slug} home={home} />
  if (!home) return null
  return (
    <>
      <Coming home={home} />
      <PastSessions id={slug} past={home.past} canName={false} />
    </>
  )
}

function Coming({ home }: { home: CampaignHome }) {
  const days = new Map<string, Row[]>()
  for (const row of home.upcoming) {
    const day = dayOf(row.startsAt)
    days.set(day, [...(days.get(day) ?? []), row])
  }
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Coming up</h2>
        <Link to="/agenda">Your agenda</Link>
      </div>
      {days.size === 0 ? (
        <p className="panel-body muted">
          {home.listing.state === 'FORMING'
            ? 'Sessions go on the calendar once the campaign starts.'
            : 'Nothing on the calendar yet.'}
        </p>
      ) : (
        [...days.entries()].map(([day, list]) => (
          <div key={day}>
            <h3 className="label" style={{ padding: '10px 16px 0' }}>
              {dayHeading(day)}, {inDays(list[0]!.startsAt)}
            </h3>
            {list.map(row => (
              <AgendaRow key={row.sessionId} row={row} within={home.listing.name} />
            ))}
          </div>
        ))
      )}
    </section>
  )
}

/**
 * The same for whoever runs it: the next session with who is coming and what they can do about it
 * (change it, lock it, call it off, ask for another day), the date polls to settle, the sessions
 * after it, and who came to those before.
 */
function Run({ id, home }: { id: string; home: CampaignHome | undefined }) {
  const record = useCampaignRecord(id)
  const plan = useCampaignPlan(id)
  const next = plan.data?.upcoming[0]
  const nextPlan = useSessionPlan(next?.sessionId)
  const [last, setLast] = useState<(Said & { off?: true }) | null>(null)
  // This page stays up from one campaign to the next: only its own.
  const said = last?.plan.campaignId === id ? last : null
  // Not until the list has caught up: it still names the one just called off.
  const after = said?.off && next && next.sessionId !== said.plan.sessionId ? next : null
  // Read from its record where its home isn't theirs to read.
  const past =
    home?.past ??
    (record.data?.sessions ?? []).map(({ sessionId, number, title, startsAt }) => ({
      ...{ sessionId, number, title, startsAt },
      recaps: []
    }))
  return (
    <>
      <Unloaded what="This campaign" query={plan} />
      {plan.data ? (
        <>
          <SaidNotice
            said={said}
            after={
              after
                ? ` Next up: ${sessionOf(after.title, plan.data.name) ?? after.title}, ${comingDay(after.startsAt)}.`
                : ''
            }
          />
          <Unloaded what="Its date polls and its record" query={record} />
          {record.data ? <OpenPolls polls={record.data.polls} /> : null}
          <Unloaded what="The next session" query={nextPlan} />
          {/* Keyed by the session, so its forms start afresh when another session becomes next. */}
          {nextPlan.data ? (
            <SessionBody
              key={nextPlan.data.sessionId}
              plan={nextPlan.data}
              onCalledOff={off =>
                setLast({ plan: off, words: `${off.name} is called off.`, off: true })
              }
              onChanged={setLast}
            />
          ) : null}
          {/* The next session is listed with the rest when its own panel can't show it. */}
          <ComingUp plan={plan.data} skip={nextPlan.data ? 1 : 0} />
          <AddSession plan={plan.data} />
          <PastSessions id={id} past={past} canName={home?.canName ?? true} record={record.data} />
        </>
      ) : null}
    </>
  )
}
