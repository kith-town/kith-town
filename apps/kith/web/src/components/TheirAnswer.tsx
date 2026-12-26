import type { ReactNode } from 'react'
import { useCampaign } from '../campaign.ts'
import type { Seat } from '../api.ts'
import type { SessionPlan } from '../session.ts'
import { Character } from './Character.tsx'
import { Face } from './Face.tsx'
import { countWords } from './Squares.tsx'

type OnIt = SessionPlan['roster'][number]

const INTENT = { in: 'Coming', out: 'Can’t make it', maybe: 'Maybe' } as const
type Said = keyof typeof INTENT | 'silent'

/** What they said, or what saying nothing means here. Once it's over, silence is no answer: they may have joined since. */
function saidOf(plan: SessionPlan, who: OnIt): Said {
  if (who.intent) return who.intent
  const over = plan.state === 'CANCELLED' || plan.state === 'PLAYED'
  return who.onRoster && plan.quorum.rule === 'unanimous' && !over ? 'in' : 'silent'
}

/** "3 coming, 1 maybe, 1 can’t": how many of those who count said what. */
export function comingCount(plan: SessionPlan): string {
  const said = plan.roster.filter(who => who.onRoster && !who.ghost).map(who => saidOf(plan, who))
  const n = (what: Said) => said.filter(one => one === what).length
  return countWords({ in: n('in'), maybe: n('maybe'), out: n('out'), noReply: n('silent') })
}

/** What somebody said of a session, the same wherever its GM reads it. */
export function TheirAnswer({ plan, who }: { plan: SessionPlan; who: OnIt }) {
  if (who.ghost) return <span className="muted">Ghost</span>
  const said = saidOf(plan, who)
  return said === 'silent' ? (
    <span className="muted">No answer yet</span>
  ) : (
    <span className={`answer ${said}`}>{INTENT[said]}</span>
  )
}

/** Somebody on a session: their character over their name, or a GM by name. */
const Names = ({ who, seat }: { who: OnIt; seat: Seat | undefined }) =>
  seat?.role === 'player' ? (
    <>
      <strong>
        <Character name={seat.character} away={seat.characterAway} />
      </strong>
      <span className="muted">{who.name}</span>
    </>
  ) : (
    <span>
      <strong>{who.name}</strong>
      {seat ? <span className="gm-word"> GM</span> : null}
    </span>
  )

/** The people of a session as the Party tab has them: whoever runs it first, each with their face and names. */
export function usePartyOf(
  roster: OnIt[]
): { who: OnIt; gm: boolean; face: ReactNode; names: ReactNode }[] {
  const seats = useCampaign().home?.roster ?? []
  const people = roster.map(who => {
    const seat = seats.find(one => one.person?.id === who.userId)
    return {
      who,
      gm: seat?.role === 'gm',
      names: <Names who={who} seat={seat} />,
      face: <Face person={seat?.person ?? { id: who.userId, name: who.name, avatarUrl: null }} />
    }
  })
  return [...people.filter(one => one.gm), ...people.filter(one => !one.gm)]
}
