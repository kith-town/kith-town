import { useState } from 'react'
import { Confirm } from '@kithtown/ui/react/confirm'
import { useCampaignMove, type CampaignPlan } from '../api.ts'
import { useCirclesIRun } from '../pages/CirclePage.tsx'
import { Failed } from './Notice.tsx'
import { useMissing } from '../missing.tsx'
import { SendButton } from './SendButton.tsx'

/**
 * Move the table to another circle you run: one circle is one Discord server,
 * so a table made in the wrong one goes to the server its game is played on.
 * Out of a circle with a server, only while it is being set up (the API refuses once
 * anybody signs up or it has sessions or a poll); its
 * channels, role and game are the old circle's, so they are cleared.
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
    <section className="panel">
      <div className="panel-head label">
        <h2>Circle</h2>
        <span role="status">{said ?? ''}</span>
      </div>
      <div className="panel-body stack" style={{ gap: 8 }}>
        <p className="muted">
          Move the campaign to another circle you run. From a circle with a Discord server, only
          before anybody signs up and before it has sessions or a poll; from one without, at any
          time, players and all. Its game system, and its Discord channel and role if it has them,
          are then picked in the new circle.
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
        message="Its game system is cleared, and its Discord channel and role if it has them, for the new circle’s own to be picked. Its players keep their places, and Kith.town invites them to that circle’s Discord server if it has one."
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
