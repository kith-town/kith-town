import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { nextEvening } from '../../../src/campaigns/recurrence.ts'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { useCampaignTransition, type CampaignPlan, type CampaignState } from '../api.ts'
import { cadence } from '../format.ts'
import { knowsZone } from '../zone.ts'
import { playersOf, useRosterMembers, type RosterList } from '../roster.ts'

const STATE: Record<CampaignState, string> = {
  FORMING: 'Forming',
  RUNNING: 'Running',
  HIATUS: 'On hiatus',
  CONCLUDED: 'Concluded'
}

/** What each move is called from where the table is, and what to say before it happens. */
function move(from: CampaignState, to: CampaignState): { label: string; confirm?: string } {
  if (to === 'RUNNING') {
    return from === 'FORMING'
      ? {
          label: 'Start it',
          confirm: 'Everybody signed up to it joins its roster.'
        }
      : { label: 'Bring it back' }
  }
  if (to === 'HIATUS') return { label: 'Rest it' }
  return {
    label: 'Conclude it',
    confirm:
      'A concluded campaign stays concluded: it can’t be started again. If it is on a game site too, it plays on there, but Kith.town schedules nothing more for it.'
  }
}

/** Who is waiting for it to start: "2 signed up, 1 on the waitlist". The first are its players, on its roster already or once it starts. */
function signupCount({ members, signups }: RosterList): string {
  const said = (
    [
      ['in', 'signed up'],
      ['waitlisted', 'on the waitlist'],
      ['interested', 'interested']
    ] as const
  ).flatMap(([state, words]) => {
    const n =
      signups.filter(s => s.state === state).length +
      (state === 'in' ? playersOf(members).length : 0)
    return n ? [`${n} ${words}`] : []
  })
  return said.join(', ') || 'Nobody’s signed up yet'
}

/** Where a campaign is in its life, and the moves from there. */
export function Lifecycle({ plan }: { plan: CampaignPlan }) {
  const transition = useCampaignTransition(plan.id)
  const [asking, setAsking] = useState<CampaignState | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  const go = (to: CampaignState) => {
    setSaid(null)
    transition.mutate(to, {
      onSuccess: ({ membersAdded, plan: now }) =>
        setSaid(
          `It is ${STATE[now.state].toLowerCase()} now.${membersAdded ? ` ${membersAdded} joined its roster.` : ''}`
        )
    })
  }
  const pending = asking ? move(plan.state, asking) : null
  const forming = plan.state === 'FORMING'
  const people = useRosterMembers(plan.id, forming).data
  const signedUp = people && signupCount(people)
  const { anchor, intervalWeeks } = plan.cadence
  const { firstSessionNumber } = plan
  // The next one, not the first: the reader's clocks may change on other days than the campaign's.
  const zone = plan.timezone ?? plan.circleTimezone
  const evening =
    forming && knowsZone(zone)
      ? nextEvening({ recurrenceAnchor: anchor, intervalWeeks, firstSessionNumber }, zone)
      : undefined
  // Half a cadence makes no sessions, though it reads as a day (a poll can leave an anchor alone).
  const plays = plan.cadence.stated
    ? `Its regular time: ${cadence({ when: { startsAt: evening?.startsAt ?? anchor, endsAt: null, intervalWeeks } }).join(', ')}.`
    : 'It has no regular time yet: set one in Settings first, or add each session yourself.'
  return (
    <section className="panel">
      <div className="panel-head label">
        <span>Where it is</span>
        <span role="status">{said ?? ''}</span>
      </div>
      <div className="panel-body stack" style={{ gap: 12 }}>
        <p>
          <span className="pill">{STATE[plan.state]}</span>
          {plan.remaining !== null ? (
            <span className="muted"> · {plan.remaining} sessions left</span>
          ) : null}
          {plan.staging ? (
            <span className="muted"> · A test campaign: it posts only to the Staging channels</span>
          ) : null}
        </p>
        {transition.error ? <p className="notice error">{transition.error.message}</p> : null}
        {plan.nextStates.length ? (
          <div className="row">
            {plan.nextStates.map(to => {
              const m = move(plan.state, to)
              return (
                <Button
                  key={to}
                  variant={to === 'CONCLUDED' ? 'danger' : to === 'RUNNING' ? 'primary' : undefined}
                  disabled={transition.isPending}
                  onClick={() => (m.confirm ? setAsking(to) : go(to))}
                >
                  {m.label}
                </Button>
              )
            })}
            {forming && signedUp ? <span className="muted">{signedUp}</span> : null}
          </div>
        ) : (
          <p className="muted">It has concluded.</p>
        )}
        {forming ? (
          <p className="muted">
            {plan.cadence.stated ? (
              plays
            ) : (
              <>
                No regular time yet.{' '}
                <Link to="/tables/$id/campaign" params={{ id: plan.id }}>
                  Set one in Settings
                </Link>
              </>
            )}
          </p>
        ) : null}
      </div>
      <Confirm
        open={pending !== null}
        heading={pending ? `${pending.label}?` : ''}
        message={[pending?.confirm, forming ? plays : ''].filter(Boolean).join(' ')}
        confirmLabel={pending?.label ?? ''}
        cancelLabel="Not yet"
        {...(asking === 'CONCLUDED' ? { danger: true } : {})}
        onStConfirm={() => {
          const to = asking
          setAsking(null)
          if (to) go(to)
        }}
        onStCancel={() => setAsking(null)}
      />
    </section>
  )
}
