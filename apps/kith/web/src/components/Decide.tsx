import { useState } from 'react'
import { Confirm } from '@kithtown/ui/react/confirm'
import type { AgendaRow as Row } from '../api.ts'
import { useSessionAct, useSessionPlan, type SessionAct } from '../session.ts'
import { ChangeSession } from './ChangeSession.tsx'
import { Failed, Unloaded } from './Notice.tsx'
import { SendButton } from './SendButton.tsx'
import { asks, playLabel } from './SessionMoves.tsx'

/** On Home, what a GM can do about a session that waits on them: play it anyway, move it or call it off. */
export function Decide({ row }: { row: Row }) {
  const read = useSessionPlan(row.sessionId)
  const act = useSessionAct(row.sessionId, row.campaignId)
  const [asking, setAsking] = useState<'play' | 'cancel' | null>(null)
  const [changing, setChanging] = useState(false)
  const plan = read.data
  const ask = plan && asking ? asks(plan)[asking] : null
  const run = (action: SessionAct, done?: () => void) =>
    act.mutate(action, done ? { onSuccess: done } : {})
  const busy = act.isPending || read.isPending
  if (read.isError && !plan) return <Unloaded what="What you can do about it" query={read} />
  return (
    <>
      <div className="row gap-8">
        {!plan || plan.can.playWithout ? (
          <SendButton variant="primary" sending={busy} onClick={() => setAsking('play')}>
            {plan ? playLabel(plan) : 'Play without them'}
          </SendButton>
        ) : null}
        {!plan || plan.can.change ? (
          <SendButton expanded={changing} sending={busy} onClick={() => setChanging(open => !open)}>
            Change the date
          </SendButton>
        ) : null}
        {!plan || plan.can.cancel ? (
          <SendButton sending={busy} onClick={() => setAsking('cancel')}>
            Call it off
          </SendButton>
        ) : null}
      </div>
      {act.isError && !(changing && act.variables.act === 'change') ? (
        <Failed>{act.error.message}</Failed>
      ) : null}
      {plan && changing ? (
        <ChangeSession
          session={plan}
          busy={act.isPending}
          refused={act.isError && act.variables.act === 'change' ? act.error.message : null}
          send={change => run({ act: 'change', ...change }, () => setChanging(false))}
          close={() => setChanging(false)}
        />
      ) : null}
      <Confirm
        open={ask !== null}
        heading={ask?.heading ?? ''}
        message={ask?.message ?? ''}
        confirmLabel={ask?.label ?? ''}
        cancelLabel={ask?.keep ?? 'Cancel'}
        {...(ask?.danger ? { danger: true } : {})}
        onStConfirm={() => {
          const which = asking
          setAsking(null)
          if (which === 'play' && plan) run({ act: 'play', out: plan.outKey })
          if (which === 'cancel') run({ act: 'cancel' })
        }}
        onStCancel={() => setAsking(null)}
      />
    </>
  )
}
