import { useState } from 'react'
import { useParams } from '@tanstack/react-router'
import { outOf, useSessionPlan, type SessionPlan } from '../session.ts'
import { Recaps, WhoCame } from '../components/PlayedSession.tsx'
import { holdingUp, type Said, SaidNotice, SessionMoves } from '../components/SessionMoves.tsx'
import { fullWhen, listed } from '../format.ts'
import { Failed, Unloaded } from '../components/Notice.tsx'
import { Refused } from '../components/Refused.tsx'
import { useIntent } from '../api.ts'
import { useCampaign } from '../campaign.ts'
import { Answers, silenceIsYes, takesAnswers } from '../components/AgendaRow.tsx'

/** How it stands, where that isn't the usual: simply on. */
const STATE: Record<string, string> = {
  JEOPARDY: 'On hold',
  LOCKED: 'Locked',
  PLAYED: 'Played',
  CANCELLED: 'Called off'
}

const INTENT = { in: 'In', out: 'Can’t make it', maybe: 'Maybe' } as const

/** Where it stands, in words. */
function standing(plan: SessionPlan): string {
  const q = plan.quorum
  const out = listed(outOf(plan))
  if (plan.state === 'CANCELLED') return 'It’s called off.'
  if (plan.state === 'PLAYED') return `${plan.roster.filter(r => r.attended).length} came.`
  if (plan.openPollIds.length)
    return plan.state === 'JEOPARDY'
      ? 'It’s on hold while the table picks another date.'
      : 'A date poll is open to move it.'
  if (plan.state === 'LOCKED')
    return `It’s on${out ? ` without ${out}` : ''}.${
      plan.can.unlock ? ' Answers are closed until you unlock it.' : ''
    }`
  if (q.rule !== 'unanimous')
    return `${q.saidIn} in${q.required ? ` of the ${q.required} it needs` : ''}.`
  if (!q.met)
    return `${listed(holdingUp(plan)) || 'Somebody'} can’t make it, so it’s on hold until you decide.`
  return out ? `It’s on without ${out}.` : 'Nobody’s said they can’t make it.'
}

/**
 * One session of a table you run: who has said what, and what you can do with
 * it (change its time or place, ask the table for a day, play without somebody, lock and unlock its date, call it off, put
 * it back on, or say a played one never happened).
 */
export function SessionTab() {
  const { sessionId } = useParams({
    from: '/shell/games/$slug/sessions/$sessionId'
  })
  const plan = useSessionPlan(sessionId)
  const [last, setSaid] = useState<Said | null>(null)
  return (
    <>
      <SaidNotice said={last?.plan.sessionId === sessionId ? last : null} />
      <Unloaded what="This session" query={plan} />
      {plan.data ? (
        <SessionBody
          key={plan.data.sessionId}
          plan={plan.data}
          onChanged={setSaid}
          onCalledOff={() => setSaid(null)}
        />
      ) : null}
    </>
  )
}

/** Its GM's own answer, where they are among those asked. */
function YourAnswer({ sessionId }: { sessionId: string }) {
  const row = useCampaign().home?.upcoming.find(one => one.sessionId === sessionId)
  const intent = useIntent()
  if (!row?.canAnswer || !takesAnswers(row)) return null
  return (
    <>
      <div className="row" style={{ gap: 12 }}>
        <span>Your answer</span>
        <Answers row={row} intent={intent} simple={silenceIsYes(row)} />
      </div>
      {intent.error ? (
        <Failed>
          <Refused error={intent.error} />
        </Failed>
      ) : null}
    </>
  )
}

export function SessionBody({
  plan,
  onCalledOff,
  onChanged
}: {
  plan: SessionPlan
  /** It was just called off here, so whoever shows the next one can say so. */
  onCalledOff?: (plan: SessionPlan) => void
  onChanged: (said: Said) => void
}) {
  const q = plan.quorum
  // Somebody who no longer plays keeps their old answer, which counts for nothing: last, and without it.
  const roster = [...plan.roster.filter(r => !r.ghost), ...plan.roster.filter(r => r.ghost)]
  // Once it's over, silence is no answer: they may have joined since.
  const over = plan.state === 'CANCELLED' || plan.state === 'PLAYED'
  const silent = q.rule === 'unanimous' && !over ? 'Counted as coming' : 'Not heard from'
  return (
    <>
      <section className="panel">
        <div className="panel-head label">
          <h2>{plan.name}</h2>
          <span className="muted">{STATE[plan.state]}</span>
        </div>
        <div className="panel-body stack" style={{ gap: 12 }}>
          <div>
            <p className="when">{fullWhen(plan.startsAt, plan.endsAt)}</p>
            {plan.location ? <p>{plan.location}</p> : null}
          </div>
          <p className="muted" style={{ fontSize: 13 }}>
            {standing(plan)}
            {plan.threadUrl ? (
              <>
                {' '}
                <a href={plan.threadUrl}>Its thread</a>
              </>
            ) : null}
            {plan.eventUrl ? (
              <>
                {' · '}
                <a href={plan.eventUrl}>Its event</a>
              </>
            ) : null}
            {plan.sync.state === 'failing'
              ? ` · Calendar sync failing: ${plan.sync.lastError ?? 'no reason given'}`
              : ''}
          </p>
          <SessionMoves plan={plan} polls onCalledOff={onCalledOff} onChanged={onChanged} />
        </div>
      </section>
      {plan.state === 'PLAYED' ? (
        <WhoCame plan={plan} />
      ) : (
        <section className="panel">
          <div className="panel-head label">
            <h2>Who’s coming</h2>
          </div>
          <div className="panel-body stack">
            <YourAnswer sessionId={plan.sessionId} />
            {roster.length ? (
              <ul className="people-list">
                {roster.map(r => (
                  <li key={r.userId}>
                    <span>{r.name}</span>
                    <span className={r.intent && !r.ghost ? `answer ${r.intent}` : 'muted'}>
                      {r.ghost
                        ? 'Ghost'
                        : r.intent
                          ? INTENT[r.intent]
                          : r.onRoster
                            ? silent
                            : 'Not heard from'}
                      {r.note && !r.ghost ? ` · ${r.note}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty">Nobody’s on its roster.</p>
            )}
          </div>
        </section>
      )}
      <Recaps plan={plan} />
    </>
  )
}
