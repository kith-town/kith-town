import { type SQL, sql } from 'drizzle-orm'
import { schema } from '../db/index.ts'
import { recapWaived } from '../logs/no-recap.ts'
import type { PersonId } from '../people.ts'
import type { PastSession } from './home-base.ts'
import type { Person } from './people.ts'

/** How long after a session its recap and the next date are still asked for. */
export const AFTER_DAYS = 14

/** A campaign's last session, until the next: what its GM has left to do, and what its players read. */
export interface AfterSession {
  sessionId: string
  number: number | null
  title: string | null
  startsAt: number
  /** Its GM's recap, or a player's where there is none. */
  recap: { author: Person; body: string } | null
  /** Where to read every recap of it. */
  url: string
  /** Where its GM writes the recap. Null for anybody else, and once one is written or there will be none. */
  writeUrl: string | null
  /** Where its GM finds the next date. Null for anybody else, and with one on the calendar or being asked about. */
  dateUrl: string | null
  /** When the next one is, leaving out one that is on hold. */
  next: number | null
}

/**
 * Whether a campaign's next date waits on its GM: nothing on the calendar, no days being voted on,
 * and no regular evening to bring one.
 */
export function dateless(nowUnix: number): SQL<number> {
  const { campaigns, datePolls, sessions } = schema
  return sql<number>`(${campaigns.state} IN ('RUNNING', 'FORMING')
    AND (${campaigns.recurrenceAnchor} IS NULL OR ${campaigns.intervalWeeks} IS NULL)
    AND NOT EXISTS (SELECT 1 FROM ${sessions} AS n WHERE n.campaign_id = ${campaigns.id}
      AND n.starts_at >= ${nowUnix} AND n.state <> 'CANCELLED')
    AND NOT EXISTS (SELECT 1 FROM ${datePolls} WHERE ${datePolls.campaignId} = ${campaigns.id}
      AND ${datePolls.status} = 'open'))`
}

/** Where its GM finds the next date, under the campaign's page on Kith. */
export const dateUrl = (page: string, state: string): string =>
  state === 'FORMING' ? `${page}#find-a-date` : `${page}/sessions#add-session`

/** What {@link afterSession} needs of a session beside its row. */
interface Left {
  /** Its GM said there won't be a recap. */
  waived: 0 | 1
  dateless: 0 | 1
  /** The viewer is its campaign's GM (`gmOf`). */
  runs: 0 | 1 | null
}

/** That, read with the sessions a campaign has played: nothing of one not over, or long over. */
export function leftAfter(nowUnix: number, viewer: PersonId) {
  const { campaigns, sessions } = schema
  return sql<string | null>`CASE WHEN ${sessions.state} = 'PLAYED'
    AND ${sessions.endsAt} >= ${nowUnix - AFTER_DAYS * 86_400} THEN json_object(
      'waived', ${recapWaived()},
      'dateless', ${dateless(nowUnix)},
      'runs', (SELECT m.user_id FROM campaign_members AS m
        JOIN users AS u ON u.person_id = m.user_id AND u.off_at IS NULL
        WHERE m.campaign_id = ${campaigns.id} AND m.role = 'gm'
        ORDER BY m.joined_at LIMIT 1) = ${viewer}) END`.mapWith(
    (left: string) => JSON.parse(left) as Left
  )
}

/** The campaign's last session as somebody in it sees it. Null while another is being played. */
export function afterSession(
  /** The sessions it has played, newest first, each with its {@link leftAfter}. */
  played: readonly { sessionId: string; after: Left | null }[],
  {
    state,
    past,
    upcoming,
    page
  }: {
    state: string
    past: PastSession[]
    upcoming: readonly { state: string; startsAt: number }[]
    /** The campaign's page on Kith. */
    page: string
  }
): AfterSession | null {
  const last = played.find(one => one.after !== null)
  const left = last?.after
  const session = past.find(one => one.sessionId === last?.sessionId)
  if (!left || !session || state === 'CONCLUDED') return null
  const { sessionId, number, title, startsAt, recaps } = session
  const byGm = recaps.filter(one => !one.byPlayer).at(-1)
  const recap = byGm ?? recaps.at(-1)
  return {
    sessionId,
    number,
    title,
    startsAt,
    recap: recap ? { author: recap.author, body: recap.body } : null,
    url: `${page}/sessions#past-${encodeURIComponent(sessionId)}`,
    writeUrl:
      left.runs && !byGm && !left.waived
        ? `${page}/sessions/${encodeURIComponent(sessionId)}`
        : null,
    dateUrl: left.runs && left.dateless ? dateUrl(page, state) : null,
    next:
      upcoming.find(row => row.state !== 'CANCELLED' && row.state !== 'JEOPARDY')?.startsAt ?? null
  }
}
