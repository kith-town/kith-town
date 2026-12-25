import { useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { focusPage } from '@kithtown/ui/focus'
import { Confirm } from '@kithtown/ui/react/confirm'
import { say } from '@kithtown/ui/say'
import { useBackOn, useCampaignTransition, type CampaignPlan, type CampaignState } from '../api.ts'
import { isoDay, plainDay } from '../format.ts'
import { SendButton } from './SendButton.tsx'
import { Failed } from './Notice.tsx'

/** How a campaign stands, where that isn't the usual. Whether it plays regularly yet, its sessions say. */
export const STATE: Partial<Record<CampaignState, string>> = {
  HIATUS: 'On a break',
  CONCLUDED: 'Concluded'
}

/** What each move is called from where the table is, and what to say before it happens. */
function move(
  plan: CampaignPlan,
  to: CampaignState,
  planned: number,
  /** For a break, the day it comes back. */
  backOn: string
): { label: string; heading: string; confirm?: string } {
  const come =
    planned === 0
      ? 'Its sessions stop'
      : `${planned === 1 ? 'One planned session comes' : `${planned} planned sessions come`} off everybody’s calendar`
  if (to === 'RUNNING') return { label: 'Bring campaign back', heading: `Bring ${plan.name} back?` }
  if (to === 'HIATUS')
    return {
      label: 'Take a break',
      heading: `Put ${plan.name} on a break?`,
      confirm: `${come} until ${backOn ? plainDay(backOn) : 'you bring it back'}.${plan.discordChannelId && !plan.staging ? ' Its Discord channel is told in a couple of minutes.' : ''}`
    }
  return {
    label: 'Conclude campaign',
    heading: `Conclude ${plan.name}?`,
    confirm: `${plan.state === 'HIATUS' ? '' : `${come}. `}It can’t be started again. If it is on a game site too, it plays on there, but Kith.town schedules nothing more for it.`
  }
}

/** The moves of a campaign's life from where it is, and the question before those that ask one. */
function useMoves(plan: CampaignPlan) {
  const transition = useCampaignTransition(plan.id)
  const [asking, setAsking] = useState<CampaignState | null>(null)
  const [said, setSaid] = useState('')
  const newDay = useBackOn(plan.id)
  const [backOn, setBackOn] = useState(plan.backOn ?? '')
  // Changed under the field, as when the break ends: what was picked for it is over.
  const [was, setWas] = useState(plan.backOn)
  if (was !== plan.backOn) {
    setWas(plan.backOn)
    setBackOn(plan.backOn ?? '')
  }
  const planned = plan.upcoming.length
  const go = (to: CampaignState) => {
    setSaid('')
    newDay.reset()
    transition.mutate(to === 'HIATUS' && backOn ? { to, backOn } : { to }, {
      onSuccess: ({ plan: now }) => {
        const words = `${plan.name} is ${(STATE[now.state] ?? 'Back on').toLowerCase()} ${
          now.backOn ? `until ${plainDay(now.backOn)}` : 'now'
        }.`
        setSaid(words)
        // On its Overview the box that asked is gone by then, and the line under it too.
        say(words)
        focusPage()
      }
    })
  }
  const pending = asking ? move(plan, asking, planned, backOn) : null
  return {
    said,
    transition,
    failed: transition.error ?? newDay.error,
    /** The day it comes back by itself, to say before a break or to change on one. */
    day: (
      <div className="field break-day">
        <label htmlFor="back-on">Back on</label>
        <input
          id="back-on"
          type="date"
          min={isoDay(new Date(Date.now() + 86_400_000))}
          value={backOn}
          aria-describedby="back-on-hint"
          onChange={e => setBackOn(e.target.value)}
        />
        <p className="hint" id="back-on-hint">
          Its sessions show again from that day. Leave it empty to bring it back yourself.
        </p>
      </div>
    ),
    saveDay: (
      <SendButton
        sending={newDay.isPending}
        onClick={() => {
          setSaid('')
          transition.reset()
          newDay.mutate(backOn || null, {
            onSuccess: ({ plan: now }) =>
              setSaid(
                now.backOn
                  ? `${plan.name} comes back on ${plainDay(now.backOn)}.`
                  : `${plan.name} is on a break until you bring it back.`
              )
          })
        }}
      >
        Save date
      </SendButton>
    ),
    button: (to: CampaignState, variant?: 'primary' | 'danger') => {
      const { label, confirm } = move(plan, to, planned, backOn)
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
        message={pending?.confirm ?? ''}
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
function Step({
  name,
  says,
  fields,
  children
}: {
  name: string
  says: ReactNode
  /** What it asks for first, under its words. */
  fields?: ReactNode
  children?: ReactNode
}) {
  return (
    <li className="step">
      <div>
        <h3>{name}</h3>
        <p className="muted">{says}</p>
        {fields ? <div className="step-fields">{fields}</div> : null}
      </div>
      {children}
    </li>
  )
}

/** On a campaign's Overview while it is on a break: the way back. */
export function OnABreak({ plan }: { plan: CampaignPlan }) {
  const { button, transition } = useMoves(plan)
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>On a break</h2>
      </div>
      <div className="panel-body stack gap-12">
        <p className="muted">
          No sessions show until {plan.backOn ? plainDay(plan.backOn) : 'you bring it back'}.{' '}
          <Link to="/games/$slug/settings" params={{ slug: plan.id }} hash="conclude">
            {plan.backOn ? 'Change the day' : 'Set the day it’s back'}
          </Link>
        </p>
        {transition.error ? <Failed>{transition.error.message}</Failed> : null}
        <div className="row">
          {plan.nextStates.includes('RUNNING') ? button('RUNNING', 'primary') : null}
        </div>
      </div>
    </section>
  )
}

/** The last of a campaign's Settings: a break, which it comes back from, and its end, which it doesn't. */
export function Conclude({ plan }: { plan: CampaignPlan }) {
  const { button, question, said, failed, day, saveDay } = useMoves(plan)
  const can = (to: CampaignState) => plan.nextStates.includes(to)
  return (
    <section className="panel" id="conclude">
      <div className="panel-head label">
        <h2>Break or conclude</h2>
      </div>
      <ul className="steps">
        {can('HIATUS') ? (
          <Step name="Take a break" says="Its sessions stop until it’s back." fields={day}>
            {button('HIATUS')}
          </Step>
        ) : null}
        {plan.state === 'HIATUS' && can('RUNNING') ? (
          <Step
            name="On a break"
            says={`No sessions show until ${plan.backOn ? plainDay(plan.backOn) : 'you bring it back'}.`}
            fields={
              <>
                {day}
                {saveDay}
              </>
            }
          >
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
        {failed ? <Failed>{failed.message}</Failed> : null}
        <p role="status">{said}</p>
      </div>
      {question}
    </section>
  )
}
