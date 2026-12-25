import { and, asc, eq, gte, isNull, lt, notInArray } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { sessionTitle } from '../projection/target.ts'

export interface PastRow {
  sessionId: string
  title: string
  startsAt: number
  campaignId: string
  campaignName: string
  role: 'gm' | 'player'
  recap: boolean
}

/**
 * The sessions somebody's campaigns have played between two moments, and whether there were any
 * before. A campaign on a break or concluded counts: its evenings happened. What was played is what
 * a campaign's own page says was (`pastSessions` in ./home-base.ts).
 */
export async function pastAgenda(
  env: Env,
  person: PersonId,
  from: number,
  to: number,
  now: Date
): Promise<{ rows: PastRow[]; earlier: boolean }> {
  const { campaignMembers, campaigns, sessionLogs, sessions } = schema
  const d = db(env)
  const played = and(
    eq(campaignMembers.userId, person),
    isNull(campaigns.offAt),
    notInArray(sessions.state, ['CANCELLED', 'JEOPARDY'])
  )
  const [found, before] = await Promise.all([
    d
      .select({
        session: sessions,
        campaign: campaigns,
        role: campaignMembers.role,
        log: sessionLogs.id
      })
      .from(sessions)
      .innerJoin(campaigns, eq(sessions.campaignId, campaigns.id))
      .innerJoin(campaignMembers, eq(campaignMembers.campaignId, campaigns.id))
      .leftJoin(
        sessionLogs,
        and(eq(sessionLogs.sessionId, sessions.id), eq(sessionLogs.byPlayer, 0))
      )
      .where(
        and(
          played,
          gte(sessions.startsAt, from),
          lt(sessions.startsAt, Math.min(to, Math.floor(now.getTime() / 1000)))
        )
      )
      .orderBy(asc(sessions.startsAt), asc(sessions.id))
      .all(),
    d
      .select({ id: sessions.id })
      .from(sessions)
      .innerJoin(campaigns, eq(sessions.campaignId, campaigns.id))
      .innerJoin(campaignMembers, eq(campaignMembers.campaignId, campaigns.id))
      .where(and(played, lt(sessions.startsAt, from)))
      .limit(1)
      .get()
  ])
  // A session is found once for each recap and each seat; a GM's seat wins over a player's.
  const rows = new Map<string, PastRow>()
  for (const { session, campaign, role, log } of found) {
    const known = rows.get(session.id)
    rows.set(session.id, {
      sessionId: session.id,
      title: sessionTitle({ session, campaign }),
      startsAt: session.startsAt,
      campaignId: campaign.id,
      campaignName: campaign.name,
      role: role === 'gm' ? 'gm' : (known?.role ?? 'player'),
      recap: log !== null || (known?.recap ?? false)
    })
  }
  return { rows: [...rows.values()], earlier: before !== undefined }
}
