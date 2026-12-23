import { useState } from 'react'
import { useParams } from '@tanstack/react-router'
import { useCampaignPlan } from '../api.ts'
import { comingDay, sessionOf } from '../format.ts'
import { useSessionPlan } from '../session.ts'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { AddSession } from '../components/AddSession.tsx'
import { Lifecycle } from '../components/Lifecycle.tsx'
import { ComingUp } from './CampaignTab.tsx'
import { SaidNotice, SessionBody, type Said } from './SessionTab.tsx'

/**
 * A table's front in the dashboard, the tab it opens on: its next session with
 * who is coming and what you can do about it (change it, lock it, call it
 * off, ask for another day), the sessions after it, and where the table is in its life.
 */
export function TableSessions() {
  const { id } = useParams({ from: '/shell/dashboard/campaign/tables/$id' })
  const plan = useCampaignPlan(id)
  const next = plan.data?.upcoming[0]
  const nextPlan = useSessionPlan(next?.sessionId)
  const [last, setLast] = useState<(Said & { off?: true }) | null>(null)
  // This page stays up from one campaign to the next: only its own.
  const said = last?.plan.campaignId === id ? last : null
  // Not until the list has caught up: it still names the one just called off.
  const after = said?.off && next && next.sessionId !== said.plan.sessionId ? next : null
  return (
    <>
      {plan.isError ? (
        <div className="notice error">
          <p>{plan.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {plan.isPending ? <div aria-busy="true" /> : null}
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
          {nextPlan.isError ? <p className="notice error">{nextPlan.error.message}</p> : null}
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
          <Lifecycle plan={plan.data} />
        </>
      ) : null}
    </>
  )
}
