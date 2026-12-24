import type { CampaignHome } from './api.ts'
import { sessionOf } from './format.ts'

/** A Session 0, or one of several: any session a campaign holds under a name before its regular ones. */
export interface SessionZero {
  sessionId: string
  name: string
  startsAt: number
  /** Begun already, or over. */
  played: boolean
  onHold: boolean
}

/** Every Session 0 a campaign getting ready has, in the order they are played. */
export function sessionZeros({ listing, past, upcoming }: CampaignHome): SessionZero[] {
  const played = past
    .filter(one => one.number === null)
    .map(({ sessionId, title, startsAt }) => ({
      sessionId,
      name: title ?? 'Session 0',
      startsAt,
      played: true,
      onHold: false
    }))
  const coming = upcoming
    .filter(
      row => row.state !== 'CANCELLED' && !played.some(one => one.sessionId === row.sessionId)
    )
    .map(row => ({
      sessionId: row.sessionId,
      name: sessionOf(row.title, listing.name) ?? row.title,
      startsAt: row.startsAt,
      played: false,
      onHold: row.inJeopardy
    }))
  return [...played, ...coming].sort((a, b) => a.startsAt - b.startsAt)
}

/** What the next one is called, unless its GM says otherwise. */
export const nextZeroName = (have: number): string =>
  have === 0 ? 'Session 0' : `Session 0, part ${have + 1}`
