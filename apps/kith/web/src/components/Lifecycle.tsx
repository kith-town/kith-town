import { useState, type ReactNode } from 'react'
import { focusPage } from '@kithtown/ui/focus'
import { Confirm } from '@kithtown/ui/react/confirm'
import { say } from '@kithtown/ui/say'
import { useCampaignTransition, type CampaignPlan, type CampaignState } from '../api.ts'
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
  planned: number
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
      confirm: `${come} until you bring it back.${plan.discordChannelId && !plan.staging ? ' Its Discord channel is told in a couple of minutes.' : ''}`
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
  const planned = plan.upcoming.length
  const go = (to: CampaignState) => {
    setSaid('')
    transition.mutate(to, {
      onSuccess: ({ plan: now }) => {
        const words = `${plan.name} is ${(STATE[now.state] ?? 'Back on').toLowerCase()} now.`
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

/** On a campaign's Overview while it is on a break: the way back. */
export function OnABreak({ plan }: { plan: CampaignPlan }) {
  const { button, transition } = useMoves(plan)
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>On a break</h2>
      </div>
      <div className="panel-body stack gap-12">
        <p className="muted">No sessions show until you bring it back.</p>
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
  const { button, question, said, transition } = useMoves(plan)
  const can = (to: CampaignState) => plan.nextStates.includes(to)
  return (
    <section className="panel" id="conclude">
      <div className="panel-head label">
        <h2>Break or conclude</h2>
      </div>
      <ul className="steps">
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
