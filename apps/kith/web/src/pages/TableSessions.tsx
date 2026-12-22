import { useParams } from '@tanstack/react-router'
import { useCampaignPlan, useSessionPlan } from '../api.ts'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { AddSession } from '../components/AddSession.tsx'
import { ComingUp, Lifecycle } from './CampaignTab.tsx'
import { SessionBody } from './SessionTab.tsx'
import { TableFrame } from './TablePage.tsx'

/**
 * A table's front in the dashboard, the tab it opens on: its next session with
 * who is coming and what you can do about it (lock it, call it off, find
 * another date), the sessions after it, and where the table is in its life.
 */
export function TableSessions() {
  const { id } = useParams({ from: '/shell/dashboard/tables/$id' })
  const plan = useCampaignPlan(id)
  const next = plan.data?.upcoming[0]
  const nextPlan = useSessionPlan(next?.sessionId)
  return (
    <TableFrame id={id}>
      {plan.isError ? (
        <div className="notice error">
          <p>{plan.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {plan.data ? (
        <>
          {nextPlan.isError ? <p className="notice error">{nextPlan.error.message}</p> : null}
          {/* Keyed by the session, so its forms start afresh when another session becomes next. */}
          {nextPlan.data ? (
            <SessionBody key={nextPlan.data.sessionId} plan={nextPlan.data} />
          ) : null}
          {/* The next session is listed with the rest when its own panel can't show it. */}
          <ComingUp plan={plan.data} skip={nextPlan.data ? 1 : 0} />
          <AddSession plan={plan.data} />
          <Lifecycle plan={plan.data} />
        </>
      ) : null}
    </TableFrame>
  )
}
