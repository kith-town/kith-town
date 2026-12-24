import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { nextEvening } from '../../../src/campaigns/recurrence.ts'
import { Confirm } from '@kithtown/ui/react/confirm'
import { useCampaignTransition, type CampaignPlan, type CampaignState } from '../api.ts'
import { cadence } from '../format.ts'
import { knowsZone } from '../zone.ts'
import { playersOf, useRosterMembers, type RosterList } from '../roster.ts'
import { SendButton } from './SendButton.tsx'
import { Failed } from './Notice.tsx'

export const STATE: Record<CampaignState, string> = {
  FORMING: 'Forming',
  RUNNING: 'Running',
  HIATUS: 'On a break',
  CONCLUDED: 'Concluded'
}

/** What each move is called from where the table is, and what to say before it happens. */
function move(
  plan: CampaignPlan,
  to: CampaignState,
  planned: number
): { label: string; heading: string; confirm?: string } {
  const come =
    planned === 0
      ? 'Its sessions stop'
      : `${planned === 1 ? 'One planned session comes' : `${planned} planned sessions come`} off everybody’s calendar`
  if (to === 'RUNNING') {
    return plan.state === 'FORMING'
      ? {
          label: 'Start it',
          heading: 'Start it?',
          confirm: 'Everybody signed up to it joins its roster.'
        }
      : { label: 'Bring it back', heading: 'Bring it back?' }
  }
  if (to === 'HIATUS')
    return {
      label: 'Take a break',
      heading: 'Take a break?',
      confirm: `${come} until you bring it back.${plan.discordChannelId && !plan.staging ? ' Its Discord channel is told in a couple of minutes.' : ''}`
    }
  return {
    label: 'Conclude it',
    heading: `End ${plan.name}?`,
    confirm: `${plan.state === 'HIATUS' ? '' : `${come}. `}It can’t be started again. If it is on a game site too, it plays on there, but Kith.town schedules nothing more for it.`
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
          `It’s ${STATE[now.state].toLowerCase()} now.${membersAdded ? ` ${membersAdded} joined its roster.` : ''}`
        )
    })
  }
  const planned = plan.upcoming.length
  const pending = asking ? move(plan, asking, planned) : null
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
        <h2>Running or on a break</h2>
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
        {transition.error ? <Failed>{transition.error.message}</Failed> : null}
        {plan.nextStates.length ? (
          <div className="row">
            {plan.nextStates.map(to => {
              const m = move(plan, to, planned)
              return (
                <SendButton
                  key={to}
                  variant={to === 'CONCLUDED' ? 'danger' : to === 'RUNNING' ? 'primary' : undefined}
                  sending={transition.isPending}
                  onClick={() => (m.confirm ? setAsking(to) : go(to))}
                >
                  {m.label}
                </SendButton>
              )
            })}
            {forming && signedUp ? <span className="muted">{signedUp}</span> : null}
          </div>
        ) : (
          <p className="muted">It has concluded.</p>
        )}
        {plan.state === 'HIATUS' ? (
          <p className="muted">No sessions show until you bring it back.</p>
        ) : null}
        {forming ? (
          <p className="muted">
            {plan.cadence.stated ? (
              plays
            ) : (
              <>
                No regular time yet.{' '}
                <Link to="/games/$slug/settings" params={{ slug: plan.id }}>
                  Set one in Settings
                </Link>
              </>
            )}
          </p>
        ) : null}
      </div>
      <Confirm
        open={pending !== null}
        heading={pending?.heading ?? ''}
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
