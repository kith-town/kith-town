import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { Link, useRouterState } from '@tanstack/react-router'
import { useCampaignPlan, useCampaignRecord, type CampaignHome, type CampaignPlan } from '../api.ts'
import { useCampaign } from '../campaign.ts'
import { AddSession } from '../components/AddSession.tsx'
import { AgendaRow, nextOn } from '../components/AgendaRow.tsx'
import { ComingUp } from '../components/ComingUp.tsx'
import { Unloaded } from '../components/Notice.tsx'
import { OpenPolls } from '../components/OpenPolls.tsx'
import { PastSessions } from '../components/PastSessions.tsx'
import { SaidNotice, type Said } from '../components/SessionMoves.tsx'
import { comingDay, sessionOf } from '../format.ts'
import { SkipDates } from '../components/SkipDates.tsx'
import { useOpening } from '../opening.ts'
import { sessionZeros } from '../session-zero.ts'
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
  const { next } = nextOn(home.upcoming)
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Upcoming sessions</h2>
        <Link to="/agenda">Your agenda</Link>
      </div>
      {home.upcoming.length === 0 ? (
        <p className="panel-body muted">Nothing on the calendar yet.</p>
      ) : (
        home.upcoming.map(row => (
          <AgendaRow
            key={row.sessionId}
            row={row}
            within={home.listing.name}
            near={row === next}
            outsider={!home.member}
          />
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
      recaps: [],
      mayRecap: false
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
          <Unloaded what="The date polls and past sessions" query={record} />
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
          <Planned plan={plan.data} zeros={home ? sessionZeros(home).length : 0}>
            {buttons => (
              <ComingUp
                plan={plan.data}
                rows={home?.upcoming ?? []}
                skip={nextPlan.data ? 1 : 0}
                onChanged={setLast}
              >
                {buttons}
              </ComingUp>
            )}
          </Planned>
          <PastSessions id={id} past={past} canName={home?.canName ?? true} record={record.data} />
        </>
      ) : null}
    </>
  )
}

/** The two forms that change what is planned, shut until asked for: under the list by a button each, or by a link to `#add-session`. */
function Planned({
  plan,
  zeros,
  children
}: {
  plan: CampaignPlan
  zeros: number
  /** The list, with the buttons to stand under it. */
  children: (buttons: ReactNode) => ReactNode
}) {
  const hash = useRouterState({ select: state => state.location.hash })
  const linked = hash === 'add-session' || hash === 'skip-dates' ? hash : null
  const [open, setOpen] = useState<'add-session' | 'skip-dates' | null>(linked)
  const [said, setSaid] = useState('')
  const { opener, opened } = useOpening(open)
  useEffect(() => {
    if (linked) setOpen(linked)
  }, [linked])
  const adds = plan.state === 'RUNNING' || plan.state === 'FORMING'
  const skips = plan.state === 'RUNNING'
  const done = (words = '') => {
    setSaid(words)
    setOpen(null)
  }
  const press = (which: 'add-session' | 'skip-dates') => () => {
    setSaid('')
    setOpen(now => (now === which ? null : which))
  }
  return (
    <>
      {children(
        adds ? (
          <div className="panel-body row add-row">
            <Button
              ref={opener('add-session')}
              expanded={open === 'add-session'}
              onClick={press('add-session')}
            >
              Add a session
            </Button>
            {skips ? (
              <Button
                ref={opener('skip-dates')}
                expanded={open === 'skip-dates'}
                onClick={press('skip-dates')}
              >
                Skip dates
              </Button>
            ) : null}
            <span role="status">{said}</span>
          </div>
        ) : null
      )}
      {adds && open === 'add-session' ? (
        <div ref={opened}>
          <AddSession plan={plan} zeros={zeros} onDone={done} />
        </div>
      ) : null}
      {skips && open === 'skip-dates' ? (
        <div ref={opened}>
          <SkipDates plan={plan} onDone={done} />
        </div>
      ) : null}
    </>
  )
}
