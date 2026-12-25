import type { ReactNode } from 'react'
import { useCampaign } from '../campaign.ts'
import type { SessionPlan } from '../session.ts'
import { Face } from './Face.tsx'

type OnIt = SessionPlan['roster'][number]

const INTENT = { in: 'In', out: 'Out', maybe: 'Maybe' } as const

/** What somebody said of a session, the same wherever its GM reads it. */
export function TheirAnswer({ plan, who }: { plan: SessionPlan; who: OnIt }) {
  if (who.ghost) return <span className="muted">Ghost</span>
  if (who.intent) return <span className={`answer ${who.intent}`}>{INTENT[who.intent]}</span>
  // Once it's over, silence is no answer: they may have joined since.
  const over = plan.state === 'CANCELLED' || plan.state === 'PLAYED'
  const counted = who.onRoster && plan.quorum.rule === 'unanimous' && !over
  return <span className="muted">{counted ? 'No answer, so in' : 'No answer yet'}</span>
}

/** The people of a session as the Party tab has them: whoever runs it first, each with their face. */
export function usePartyOf(roster: OnIt[]): { who: OnIt; gm: boolean; face: ReactNode }[] {
  const seats = useCampaign().home?.roster ?? []
  const people = roster.map(who => {
    const seat = seats.find(one => one.person?.id === who.userId)
    return {
      who,
      gm: seat?.role === 'gm',
      face: <Face person={seat?.person ?? { id: who.userId, name: who.name, avatarUrl: null }} />
    }
  })
  return [...people.filter(one => one.gm), ...people.filter(one => !one.gm)]
}
