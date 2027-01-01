import { useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { Confirm } from '@kithtown/ui/react/confirm'
import type { AgendaRow as Row, CampaignPlan } from '../api.ts'
import { awayWords, useParty } from '../availability.ts'
import { comingDay, sessionOf } from '../format.ts'
import { useSessionAct, useSessionPlan } from '../session.ts'
import { AgendaRow } from './AgendaRow.tsx'
import { Failed, Unloaded } from './Notice.tsx'
import { SendButton } from './SendButton.tsx'
import { SessionLine } from './SessionLine.tsx'
import { asks, type Said } from './SessionMoves.tsx'

/** A campaign's sessions to come, for its GM, those called off among them: each opens its own page. */
export function ComingUp({
  plan,
  rows,
  skip = 0,
  onChanged,
  children
}: {
  plan: CampaignPlan
  /** The same sessions as its people see them, where this GM is one of them. */
  rows: Row[]
  skip?: number
  onChanged: (said: Said) => void
  /** What stands under the list. */
  children?: ReactNode
}) {
  const clashes = new Map(
    useParty(plan.id).data?.clashes.map(one => [one.sessionId, awayWords(one.away)])
  )
  const known = new Map(rows.map(row => [row.sessionId, row]))
  const notes = new Map(plan.upcoming.map(session => [session.sessionId, session.note]))
  const off = new Set(plan.calledOff.map(session => session.sessionId))
  const sessions = [...plan.upcoming.slice(skip), ...plan.calledOff].sort(
    (a, b) => a.startsAt - b.startsAt
  )
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Upcoming sessions</h2>
      </div>
      {sessions.map(session => {
        const row = known.get(session.sessionId)
        const isOff = off.has(session.sessionId)
        if (row && !isOff)
          return (
            <AgendaRow
              key={session.sessionId}
              row={row}
              within={plan.name}
              away={clashes.get(session.sessionId)}
              opens
            />
          )
        return (
          <SessionLine
            key={session.sessionId}
            startsAt={session.startsAt}
            off={isOff}
            title={
              <Link
                className="title-link to-session"
                to="/campaigns/$slug/sessions/$sessionId"
                params={{ slug: plan.id, sessionId: session.sessionId }}
              >
                {sessionOf(session.title, plan.name) ?? session.title}
              </Link>
            }
            under={[row?.location ?? null, clashes.get(session.sessionId) ?? null]}
            note={notes.get(session.sessionId)}
            status={
              isOff ? (
                <span className="pill out">Called off</span>
              ) : 'inJeopardy' in session && session.inJeopardy ? (
                <span className="pill maybe">On hold</span>
              ) : null
            }
            action={
              isOff ? (
                <PutBackOn
                  sessionId={session.sessionId}
                  campaignId={plan.id}
                  startsAt={session.startsAt}
                  onChanged={onChanged}
                />
              ) : null
            }
          />
        )
      })}
      {plan.upcoming.length > skip ? null : (
        <p className="panel-body muted">
          {skip ? 'Nothing after it yet.' : (plan.upcomingNote ?? 'Nothing’s coming up.')}
        </p>
      )}
      {children}
    </section>
  )
}

/** On a session called off: asks first, in the words its own page has, which are read once it is pressed. */
function PutBackOn({
  sessionId,
  campaignId,
  startsAt,
  onChanged
}: {
  sessionId: string
  campaignId: string
  startsAt: number
  onChanged: (said: Said) => void
}) {
  const [asking, setAsking] = useState(false)
  const read = useSessionPlan(asking ? sessionId : undefined)
  const act = useSessionAct(sessionId, campaignId)
  const plan = read.data
  const ask = plan ? asks(plan).restore : null
  return (
    <>
      <SendButton
        className="row-answer"
        size="sm"
        label={`Put it back on: ${comingDay(startsAt)}`}
        sending={act.isPending || (asking && read.isPending)}
        onClick={() => setAsking(true)}
      >
        Put it back on
      </SendButton>
      {asking ? <Unloaded what="This session" query={read} /> : null}
      {act.error ? <Failed>{act.error.message}</Failed> : null}
      <Confirm
        open={asking && ask !== null}
        heading={ask?.heading ?? ''}
        message={ask?.message ?? ''}
        confirmLabel={ask?.label ?? ''}
        cancelLabel="Cancel"
        onStConfirm={() => {
          setAsking(false)
          if (plan)
            act.mutate(
              { act: 'restore' },
              { onSuccess: () => onChanged({ plan, words: `${plan.name} is back on.` }) }
            )
        }}
        onStCancel={() => setAsking(false)}
      />
    </>
  )
}
