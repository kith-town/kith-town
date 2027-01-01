import { Fragment, useState } from 'react'
import { useParams } from '@tanstack/react-router'
import { outOf, useSessionPlan, type SessionPlan } from '../session.ts'
import { Recaps, WhoCame } from '../components/PlayedSession.tsx'
import { holdingUp, type Said, SaidNotice, SessionMoves } from '../components/SessionMoves.tsx'
import { fullWhen, listed } from '../format.ts'
import { Failed, Unloaded } from '../components/Notice.tsx'
import { Refused } from '../components/Refused.tsx'
import { awayWords, useParty } from '../availability.ts'
import { SessionNote } from '../components/SessionNote.tsx'
import { useIntent } from '../api.ts'
import { useCampaign } from '../campaign.ts'
import { Answers, silenceIsYes, takesAnswers } from '../components/AgendaRow.tsx'
import { comingCount, TheirAnswer, usePartyOf } from '../components/TheirAnswer.tsx'

/** How it stands, where that isn't the usual: simply on. */
const STATE: Record<string, string> = {
  JEOPARDY: 'On hold',
  LOCKED: 'Locked',
  PLAYED: 'Played',
  CANCELLED: 'Called off'
}

/** Where it stands, in words. */
function standing(plan: SessionPlan): string | null {
  const q = plan.quorum
  const out = listed(outOf(plan))
  if (plan.state === 'CANCELLED') return 'It’s called off.'
  // Under Who came.
  if (plan.state === 'PLAYED') return null
  if (plan.openPollIds.length)
    return plan.state === 'JEOPARDY'
      ? 'It’s on hold while the party picks another date.'
      : 'A date poll is open to move it.'
  if (plan.state === 'LOCKED')
    return `It’s on${out ? ` without ${out}` : ''}.${
      plan.can.unlock ? ' Answers are closed until you unlock it.' : ''
    }`
  if (q.rule !== 'unanimous')
    return q.required ? `${q.saidIn} of the ${q.required} it needs said they’re coming.` : null
  if (!q.met)
    return `${listed(holdingUp(plan)) || 'Somebody'} can’t make it, so it’s on hold until you decide.`
  return out ? `It’s on without ${out}.` : 'Nobody’s said they can’t make it.'
}

/** Where it stands, with the way to it on Discord. */
function Standing({ plan }: { plan: SessionPlan }) {
  const links = [
    plan.threadUrl ? { to: plan.threadUrl, label: 'Discord thread' } : null,
    plan.eventUrl ? { to: plan.eventUrl, label: 'Discord event' } : null
  ].filter(link => link !== null)
  const says = standing(plan)
  if (!says && !links.length) return null
  return (
    <p className="muted small">
      {says}
      {links.map((link, i) => (
        <Fragment key={link.label}>
          {i ? ' · ' : ' '}
          <a href={link.to}>{link.label}</a>
        </Fragment>
      ))}
    </p>
  )
}

/**
 * One session of a table you run: who has said what, and what you can do with
 * it (change its time or place, ask the table for a day, play without somebody, lock and unlock its date, call it off, put
 * it back on, or say a played one never happened).
 */
export function SessionTab() {
  const { sessionId } = useParams({
    from: '/shell/campaigns/$slug/sessions/$sessionId'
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
    <div className="panel-body">
      <div className="row gap-12">
        <span>Your answer</span>
        <Answers row={row} intent={intent} simple={silenceIsYes(row)} />
      </div>
      {intent.error ? (
        <Failed>
          <Refused error={intent.error} />
        </Failed>
      ) : null}
    </div>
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
  // Somebody who no longer plays keeps their old answer, which counts for nothing: last, and without it.
  const roster = [...plan.roster.filter(r => !r.ghost), ...plan.roster.filter(r => r.ghost)]
  const party = usePartyOf(roster)
  const away = useParty(plan.campaignId).data?.clashes.find(
    one => one.sessionId === plan.sessionId
  )?.away
  // One given a name of its own, such as an episode's, is still its number in every sentence.
  const own = useCampaign().home?.past.find(one => one.sessionId === plan.sessionId)?.title
  return (
    <>
      <section className="panel">
        <div className="panel-head label">
          <h2>{own && own !== plan.name ? `${plan.name}, ${own}` : plan.name}</h2>
          <span className="muted">{STATE[plan.state]}</span>
        </div>
        <div className="panel-body stack gap-12">
          <div>
            <p className="when">{fullWhen(plan.startsAt, plan.endsAt)}</p>
            {plan.location ? <p>{plan.location}</p> : null}
            <SessionNote note={plan.note} />
          </div>
          <Standing plan={plan} />
          {away && plan.state !== 'CANCELLED' && plan.state !== 'PLAYED' ? (
            <p>{awayWords(away)} that day, with no answer yet.</p>
          ) : null}
          <SessionMoves plan={plan} polls onCalledOff={onCalledOff} onChanged={onChanged} />
        </div>
      </section>
      {plan.state === 'PLAYED' ? (
        <WhoCame plan={plan} />
      ) : (
        <section className="panel">
          <div className="panel-head label">
            <h2>Who’s coming</h2>
            {plan.state === 'CANCELLED' ? null : (
              <strong className="num head-count">{comingCount(plan)}</strong>
            )}
          </div>
          <YourAnswer sessionId={plan.sessionId} />
          {party.length ? (
            <ul className="short-rows ruled">
              {party.map(({ who, gm, face, names }) => (
                <li key={who.userId} className={gm ? 'gm' : undefined}>
                  {face}
                  <div className="short-row-words">
                    {names}
                    {who.note && !who.ghost ? <p className="muted">{who.note}</p> : null}
                  </div>
                  <TheirAnswer plan={plan} who={who} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="panel-body muted">Nobody’s in the party yet.</p>
          )}
        </section>
      )}
      <Recaps plan={plan} />
    </>
  )
}
