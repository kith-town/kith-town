import { Link } from '@tanstack/react-router'
import type { AgendaRow as Row, CampaignPlan } from '../api.ts'
import { sessionOf } from '../format.ts'
import { AgendaRow } from './AgendaRow.tsx'
import { SessionLine } from './SessionLine.tsx'

/** A campaign's sessions to come, for its GM, those called off among them: each opens its own page. */
export function ComingUp({
  plan,
  rows,
  skip = 0
}: {
  plan: CampaignPlan
  /** The same sessions as its people see them, where this GM is one of them. */
  rows: Row[]
  skip?: number
}) {
  const known = new Map(rows.map(row => [row.sessionId, row]))
  const off = new Set(plan.calledOff.map(session => session.sessionId))
  const sessions = [...plan.upcoming.slice(skip), ...plan.calledOff].sort(
    (a, b) => a.startsAt - b.startsAt
  )
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Upcoming sessions</h2>
      </div>
      {sessions.map(session => {
        const row = known.get(session.sessionId)
        const isOff = off.has(session.sessionId)
        if (row && !isOff)
          return <AgendaRow key={session.sessionId} row={row} within={plan.name} opens />
        return (
          <SessionLine
            key={session.sessionId}
            startsAt={session.startsAt}
            off={isOff}
            title={
              <Link
                className="title-link"
                to="/games/$slug/sessions/$sessionId"
                params={{ slug: plan.id, sessionId: session.sessionId }}
              >
                {sessionOf(session.title, plan.name) ?? session.title}
              </Link>
            }
            under={[isOff ? 'Open the session to put it back on' : null]}
            status={
              isOff ? (
                <span className="pill out">Called off</span>
              ) : 'inJeopardy' in session && session.inJeopardy ? (
                <span className="pill maybe">On hold</span>
              ) : null
            }
          />
        )
      })}
      {plan.upcoming.length > skip ? null : (
        <p className="panel-body muted">
          {skip ? 'Nothing after it yet.' : (plan.upcomingNote ?? 'Nothing’s coming up.')}
        </p>
      )}
    </section>
  )
}
