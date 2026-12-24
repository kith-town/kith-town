import { useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { nextEvening } from '../../../src/campaigns/recurrence.ts'
import { focusPage } from '@kithtown/ui/focus'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { say } from '@kithtown/ui/say'
import { useCampaignTransition, useListing, type CampaignPlan, type CampaignState } from '../api.ts'
import { cadence } from '../format.ts'
import { knowsZone } from '../zone.ts'
import { playersOf, useInviteLink, useRosterMembers, type RosterList } from '../roster.ts'
import { useCopy } from '../said.ts'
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
          label: 'Start campaign',
          heading: `Start ${plan.name}?`,
          confirm: 'Everybody signed up joins the party.'
        }
      : { label: 'Bring campaign back', heading: `Bring ${plan.name} back?` }
  }
  if (to === 'HIATUS')
    return {
      label: 'Take a break',
      heading: `Put ${plan.name} on a break?`,
      confirm: `${come} until you bring it back.${plan.discordChannelId && !plan.staging ? ' Its Discord channel is told in a couple of minutes.' : ''}`
    }
  return {
    label: 'Conclude campaign',
    heading: `Conclude ${plan.name}?`,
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

/** The moves of a campaign's life from where it is, and the question before those that ask one. */
function useMoves(plan: CampaignPlan, plays = '') {
  const transition = useCampaignTransition(plan.id)
  const [asking, setAsking] = useState<CampaignState | null>(null)
  const [said, setSaid] = useState('')
  const planned = plan.upcoming.length
  const go = (to: CampaignState) => {
    setSaid('')
    transition.mutate(to, {
      onSuccess: ({ membersAdded, plan: now }) => {
        const words = `${plan.name} is ${STATE[now.state].toLowerCase()} now.${membersAdded ? ` ${membersAdded} joined its party.` : ''}`
        setSaid(words)
        // On its Overview the box that asked is gone by then, and the line under it too.
        say(words)
        focusPage()
      }
    })
  }
  const pending = asking ? move(plan, asking, planned) : null
  return {
    said,
    transition,
    button: (to: CampaignState, variant?: 'primary' | 'danger') => {
      const { label, confirm } = move(plan, to, planned)
      return (
        <SendButton
          {...(variant ? { variant } : {})}
          sending={transition.isPending}
          onClick={() => (confirm ? setAsking(to) : go(to))}
        >
          {label}
        </SendButton>
      )
    },
    question: (
      <Confirm
        open={pending !== null}
        heading={pending?.heading ?? ''}
        message={[pending?.confirm, asking === 'RUNNING' ? plays : ''].filter(Boolean).join(' ')}
        confirmLabel={pending?.label ?? ''}
        cancelLabel="Cancel"
        {...(asking === 'CONCLUDED' ? { danger: true } : {})}
        onStConfirm={() => {
          const to = asking
          setAsking(null)
          if (to) go(to)
        }}
        onStCancel={() => setAsking(null)}
      />
    )
  }
}

/** One thing to do: what it is, how it stands, and its button at the end. */
function Step({ name, says, children }: { name: string; says: ReactNode; children?: ReactNode }) {
  return (
    <li className="step">
      <div>
        <h3>{name}</h3>
        <p className="muted">{says}</p>
      </div>
      {children}
    </li>
  )
}

/** On a campaign's Overview while it isn't running: what is left before it starts, or the way back from a break. */
export function Lifecycle({ plan }: { plan: CampaignPlan }) {
  return plan.state === 'FORMING' ? <BeforeYouStart plan={plan} /> : <OnABreak plan={plan} />
}

function OnABreak({ plan }: { plan: CampaignPlan }) {
  const { button, transition } = useMoves(plan)
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>On a break</h2>
      </div>
      <div className="panel-body stack" style={{ gap: 12 }}>
        <p className="muted">No sessions show until you bring it back.</p>
        {transition.error ? <Failed>{transition.error.message}</Failed> : null}
        <div className="row">
          {plan.nextStates.includes('RUNNING') ? button('RUNNING', 'primary') : null}
        </div>
      </div>
    </section>
  )
}

const SEEN_BY = {
  public: 'Anyone. It’s listed with other campaigns.',
  members: 'Only its party. Your invite link works too.',
  organisers: 'Only whoever runs the circle. Your invite link works too.'
} as const

/** What a campaign may still want before it starts, each with its own button, and the start. */
function BeforeYouStart({ plan }: { plan: CampaignPlan }) {
  const people = useRosterMembers(plan.id).data
  const listing = useListing('campaign', plan.id).data?.listing
  const link = useInviteLink(plan.id).data
  const [copied, copy] = useCopy()
  const { anchor, intervalWeeks } = plan.cadence
  const { firstSessionNumber } = plan
  // The next one, not the first: the reader's clocks may change on other days than the campaign's.
  const zone = plan.timezone ?? plan.circleTimezone
  const evening = knowsZone(zone)
    ? nextEvening({ recurrenceAnchor: anchor, intervalWeeks, firstSessionNumber }, zone)
    : undefined
  // Half a cadence makes no sessions, though it reads as a day (a poll can leave an anchor alone).
  const regular = plan.cadence.stated
    ? `${cadence({ when: { startsAt: evening?.startsAt ?? anchor, endsAt: null, intervalWeeks } }).join(', ')}.`
    : null
  const { button, question, transition } = useMoves(
    plan,
    regular
      ? `It plays ${regular.charAt(0).toLowerCase()}${regular.slice(1)}`
      : 'It has no regular time, so you add each session yourself.'
  )
  const taken = people
    ? playersOf(people.members).length + people.signups.filter(s => s.state === 'in').length
    : 0
  const open = plan.capacity === null ? null : Math.max(0, plan.capacity - taken)
  const seats =
    open === null
      ? ''
      : open === 0
        ? ' Every seat is taken.'
        : ` ${open} seat${open === 1 ? '' : 's'} open.`
  const settings = { to: '/games/$slug/settings', params: { slug: plan.id } } as const
  return (
    <>
      <section className="panel">
        <div className="panel-head label">
          <h2>Before you start</h2>
        </div>
        <ul className="steps">
          <Step
            name="When you play"
            says={
              regular ??
              'Needed only if the campaign repeats. You can also add sessions one by one.'
            }
          >
            <Link {...settings} hash="when" className="btn">
              {regular ? 'Change the time' : 'Set a time'}
            </Link>
          </Step>
          <Step name="Players" says={people ? `${signupCount(people)}.${seats}` : '\u00a0'}>
            {link ? (
              <Button className="copy-invite" onClick={() => copy(link.url)}>
                <span aria-live="polite">{copied ? 'Copied' : 'Copy the invite link'}</span>
              </Button>
            ) : null}
          </Step>
          {listing ? (
            <Step
              name="Who can see it"
              says={SEEN_BY[listing.visibility as keyof typeof SEEN_BY] ?? SEEN_BY.members}
            >
              <Link {...settings} hash="campaign" className="btn">
                Change<span className="visually-hidden"> who can see the campaign</span>
              </Link>
            </Step>
          ) : null}
        </ul>
        <div className="panel-foot">
          {transition.error ? <Failed>{transition.error.message}</Failed> : null}
          <div className="row" style={{ gap: 14 }}>
            {plan.nextStates.includes('RUNNING') ? button('RUNNING', 'primary') : null}
            <span className="muted">Sessions go on everybody’s agenda once it starts.</span>
          </div>
          {plan.staging ? (
            <p className="muted">A test campaign: it posts only to the Staging channels.</p>
          ) : null}
        </div>
        {question}
      </section>
      <section className="panel">
        <div className="panel-head label">
          <h2>Play a Session 0 first</h2>
        </div>
        <div className="step">
          <p className="muted">Everybody signed up is asked to it.</p>
          <Link
            to="/games/$slug/sessions"
            params={{ slug: plan.id }}
            hash="add-session"
            className="btn"
          >
            Add a Session 0
          </Link>
        </div>
      </section>
    </>
  )
}

/** The last of a campaign's Settings: a break, which it comes back from, and its end, which it doesn't. */
export function Conclude({ plan }: { plan: CampaignPlan }) {
  const { button, question, said, transition } = useMoves(plan)
  const can = (to: CampaignState) => plan.nextStates.includes(to)
  return (
    <section className="panel" id="conclude">
      <div className="panel-head label">
        <h2>Conclude campaign</h2>
      </div>
      <ul className="steps">
        {plan.state === 'FORMING' ? (
          <Step
            name="Not started yet"
            says="Start it from its Overview. After that you can take a break or conclude it here."
          >
            <Button href={`/games/${encodeURIComponent(plan.id)}`}>Open Overview</Button>
          </Step>
        ) : null}
        {can('HIATUS') ? (
          <Step name="Take a break" says="Its sessions stop until you bring it back.">
            {button('HIATUS')}
          </Step>
        ) : null}
        {plan.state === 'HIATUS' && can('RUNNING') ? (
          <Step name="On a break" says="No sessions show until you bring it back.">
            {button('RUNNING')}
          </Step>
        ) : null}
        {can('CONCLUDED') ? (
          <Step name="Conclude for good" says="It can’t be started again.">
            {button('CONCLUDED', 'danger')}
          </Step>
        ) : plan.state === 'CONCLUDED' ? (
          <Step name="Concluded" says="Its record stays here." />
        ) : null}
      </ul>
      <div className="panel-foot">
        {transition.error ? <Failed>{transition.error.message}</Failed> : null}
        <p role="status">{said}</p>
      </div>
      {question}
    </section>
  )
}
