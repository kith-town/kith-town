import { Link } from '@tanstack/react-router'
import type { CampaignPlan } from '../api.ts'
import { dayHeading, dayOf, time } from '../format.ts'

/** A campaign's sessions to come, for its GM: each opens its own page. */
export function ComingUp({ plan, skip = 0 }: { plan: CampaignPlan; skip?: number }) {
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>{skip ? 'After that' : 'Coming up'}</h2>
      </div>
      <div className="panel-body">
        {plan.upcoming.length > skip ? (
          <ul className="plan-list">
            {plan.upcoming.slice(skip).map(s => (
              <li key={s.sessionId}>
                <Link
                  to="/games/$slug/sessions/$sessionId"
                  params={{ slug: plan.id, sessionId: s.sessionId }}
                >
                  <strong>{s.title}</strong>
                </Link>
                <span className="muted">
                  {dayHeading(dayOf(s.startsAt))}, {time(s.startsAt)} to {time(s.endsAt)}
                  {s.inJeopardy ? ' · On hold' : ''}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">
            {skip ? 'Nothing after it yet.' : (plan.upcomingNote ?? 'Nothing’s coming up.')}
          </p>
        )}
        {plan.calledOff.length ? (
          <ul className="plan-list">
            {plan.calledOff.map(s => (
              <li key={s.sessionId}>
                <Link
                  to="/games/$slug/sessions/$sessionId"
                  params={{ slug: plan.id, sessionId: s.sessionId }}
                >
                  <strong>{s.title}</strong>
                </Link>
                <span className="muted">
                  {dayHeading(dayOf(s.startsAt))}, {time(s.startsAt)} · Called off
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  )
}
