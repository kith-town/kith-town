import { useState } from 'react'
import { Confirm } from '@kithtown/ui/react/confirm'
import { useCampaignMove, type CampaignPlan } from '../api.ts'
import { useCirclesIRun } from '../circles.ts'
import { Failed } from './Notice.tsx'
import { useMissing } from '../missing.tsx'
import { SendButton } from './SendButton.tsx'

/**
 * Move the table to another circle you run: one circle is one Discord server,
 * so a table made in the wrong one goes to the server its game is played on.
 * Out of a circle with a server, only while it is being set up (the API refuses once
 * anybody signs up or it has sessions or a poll); its
 * channels and role are the old circle's, so they are cleared.
 */
export function MoveCircle({ plan }: { plan: CampaignPlan }) {
  const { circles } = useCirclesIRun()
  const others = circles.filter(c => c.id !== plan.circleId)
  const move = useCampaignMove(plan.id)
  const [to, setTo] = useState('')
  const [asking, setAsking] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const picked = others.find(c => c.id === to)
  const needs = useMissing({ 'move-circle': !picked && 'Pick a circle to move it to.' })
  if (!others.length) return null
  return (
    <section className="panel" id="circle">
      <div className="panel-head label">
        <h2>Circle</h2>
        <span role="status">{said ?? ''}</span>
      </div>
      <div className="panel-body stack gap-8">
        <p className="muted">
          Move this campaign to another circle you run. If this circle has a Discord server, you can
          only do it before anyone signs up and before there are sessions or a poll. You’ll need to
          pick the Discord channel and role again.
        </p>
        <div className="row">
          <select
            id="move-circle"
            aria-label="Move campaign to"
            {...needs.mark('move-circle')}
            value={to}
            onChange={e => {
              setTo(e.target.value)
              setSaid(null)
            }}
          >
            <option value="">Pick a circle</option>
            {others.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <SendButton sending={move.isPending} onClick={() => needs.ready() && setAsking(true)}>
            Move it
          </SendButton>
          {needs.say('move-circle')}
        </div>
        {move.error ? <Failed>{move.error.message}</Failed> : null}
      </div>
      <Confirm
        open={asking && picked !== undefined}
        heading={picked ? `Move the campaign to ${picked.name}?` : ''}
        message="Its Discord channel and role, if it has them, are cleared for the new circle’s own to be picked. Its players keep their places, and Kith.town invites them to that circle’s Discord server if it has one."
        confirmLabel="Move campaign"
        cancelLabel="Cancel"
        onStConfirm={() => {
          setAsking(false)
          if (!picked) return
          move.mutate(picked.id, {
            onSuccess: () => {
              setSaid(`It is in ${picked.name} now.`)
              setTo('')
            }
          })
        }}
        onStCancel={() => setAsking(false)}
      />
    </section>
  )
}
