import { useEffect, useRef, useState } from 'react'
import { useParams } from '@tanstack/react-router'
import { useCampaignPlan } from '../api.ts'
import { comingDay, sessionOf } from '../format.ts'
import { useSessionPlan, type SessionPlan } from '../session.ts'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { AddSession } from '../components/AddSession.tsx'
import { Lifecycle } from '../components/Lifecycle.tsx'
import { ComingUp } from './CampaignTab.tsx'
import { SessionBody } from './SessionTab.tsx'

/**
 * A table's front in the dashboard, the tab it opens on: its next session with
 * who is coming and what you can do about it (lock it, call it off, find
 * another date), the sessions after it, and where the table is in its life.
 */
export function TableSessions() {
  const { id } = useParams({ from: '/shell/dashboard/campaign/tables/$id' })
  const plan = useCampaignPlan(id)
  const next = plan.data?.upcoming[0]
  const nextPlan = useSessionPlan(next?.sessionId)
  const [last, setOff] = useState<SessionPlan | null>(null)
  // This page stays up from one campaign to the next: only its own.
  const off = last?.campaignId === id ? last : null
  const said = useRef<HTMLParagraphElement>(null)
  // Its panel gives way to the next session's, so the reader is put where that is said.
  useEffect(() => {
    if (off) said.current?.focus()
  }, [off])
  // Not until the list has caught up: it still names the one just called off.
  const after = next && next.sessionId !== off?.sessionId ? next : null
  return (
    <>
      {plan.isError ? (
        <div className="notice error">
          <p>{plan.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {plan.data ? (
        <>
          {off ? (
            <p className="notice" role="status" tabIndex={-1} ref={said}>
              {off.name} is called off.
              {off.tellsDiscord ? ' The table will be told in Discord.' : ''}
              {after
                ? ` Next up: ${sessionOf(after.title, plan.data.name) ?? after.title}, ${comingDay(after.startsAt)}.`
                : ''}
            </p>
          ) : null}
          {nextPlan.isError ? <p className="notice error">{nextPlan.error.message}</p> : null}
          {/* Keyed by the session, so its forms start afresh when another session becomes next. */}
          {nextPlan.data ? (
            <SessionBody key={nextPlan.data.sessionId} plan={nextPlan.data} onCalledOff={setOff} />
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
