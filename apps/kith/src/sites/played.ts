/**
 * A game site saw a linked campaign's group play (`POST /v1/site-campaigns/{link}/played`, through
 * KithGateway). One nobody put on the calendar is written down as played, so its GM is asked who
 * came and for a recap as after any other. It is the site's word and nobody's act: it starts no
 * campaign, and a GM who says it never happened is never told again that it did.
 */
import type { z } from '@hono/zod-openapi'
import { and, eq, isNull, ne, sql } from 'drizzle-orm'
import type { SitePlayed, SitePlayedAnswer } from '../api/v1/site-contract.ts'
import { assumeJob } from '../attendance/assume.ts'
import { placeholderLocation } from '../campaigns/materialise.ts'
import { sessionRosterOf } from '../campaigns/roster.ts'
import { SESSION_CANCELLED_AFTER, SESSION_SEEN_PLAYED } from '../db/audit.ts'
import { chunks } from '../db/chunks.ts'
import { db, schema } from '../db/index.ts'
import { currentPerson } from '../db/users.ts'
import type { Env } from '../env.ts'
import { rearmStatement } from '../jobs/arm.ts'
import type { PersonId } from '../people.ts'
import { isTaken } from '../sessions/add.ts'
import { AskRefused } from './asks.ts'
import type { Site } from './index.ts'
import { linkOf } from './links.ts'

/** How far from a session on the calendar play may be and still be that session. */
const NEAR = 6 * 3_600
/** The longest one sitting is, and how long after it a site may still say so: as long as a recap is asked for. */
const LONGEST = 24 * 3_600
const LATE = 14 * 86_400

export async function sitePlayed(
  env: Env,
  site: Site,
  linkId: string,
  { startsAt, endsAt, people }: z.infer<typeof SitePlayed>,
  now = new Date()
): Promise<z.infer<typeof SitePlayedAnswer>> {
  const link = await linkOf(env, site, linkId)
  if (!link) throw new AskRefused('not_found', 'That campaign isn’t linked to Kith.town any more.')
  const nowUnix = Math.floor(now.getTime() / 1000)
  if (endsAt <= startsAt || endsAt - startsAt > LONGEST || endsAt > nowUnix + 60)
    throw new AskRefused('invalid', 'A session that has ended, a day long at most.')
  if (endsAt < nowUnix - LATE) return { recorded: false }

  const d = db(env)
  const { attendance, auditLog, campaigns, sessions } = schema
  const campaign = await d
    .select()
    .from(campaigns)
    .where(
      and(
        eq(campaigns.id, link.campaignId),
        isNull(campaigns.offAt),
        ne(campaigns.state, 'CONCLUDED')
      )
    )
    .get()
  if (!campaign) return { recorded: false }

  const roster = await sessionRosterOf(env, campaign.id)
  const named = await Promise.all(people.map(id => currentPerson(env, id as PersonId)))
  // Only somebody on it can have played it.
  const came = new Set(named.filter(id => roster.some(seat => seat.userId === id)))
  if (came.size === 0) return { recorded: false }

  // The same play told of twice is the same session.
  const sessionId = `${link.id}-${startsAt}`
  const batch = d.batch([
    d.insert(sessions).values({
      id: sessionId,
      kind: 'campaign_session',
      campaignId: campaign.id,
      number: numberAt(campaign, startsAt),
      startsAt,
      endsAt: unlessKnown(campaign.id, startsAt, endsAt),
      location: placeholderLocation(campaign),
      state: 'PLAYED'
    }),
    // Whoever isn't named may have sat there with no sheet open: blank, for the GM to say.
    ...chunks(roster, 20).map(some =>
      d.insert(attendance).values(
        some.map(({ userId }) => ({
          sessionId,
          userId,
          ...(came.has(userId) ? { attended: 1, attendedSource: 'auto' as const } : {})
        }))
      )
    ),
    d.insert(auditLog).values({
      id: crypto.randomUUID(),
      action: SESSION_SEEN_PLAYED,
      targetType: 'session',
      targetId: sessionId,
      detail: { after: { site, startsAt, endsAt } }
    }),
    // Its register goes to the GM as any other's does.
    rearmStatement(d, [assumeJob(sessionId, nowUnix)])
  ])
  try {
    await batch
  } catch (error) {
    if (isTaken(error)) return { recorded: false }
    throw error
  }
  return { recorded: true }
}

/** The campaign's next number, where no cadence hands them out and nothing later has one yet. */
function numberAt(campaign: typeof schema.campaigns.$inferSelect, startsAt: number) {
  const { recurrenceAnchor, intervalWeeks, state } = campaign
  // A first number would start one still getting ready, which is its GM's to do.
  if (state !== 'RUNNING' || (recurrenceAnchor !== null && intervalWeeks !== null)) return null
  const { sessions } = schema
  return sql<number>`(SELECT CASE WHEN max(${sessions.startsAt}) > ${startsAt} THEN NULL
    ELSE coalesce(max(${sessions.number}) + 1, ${campaign.firstSessionNumber}) END FROM ${sessions}
    WHERE ${sessions.campaignId} = ${campaign.id} AND ${sessions.number} IS NOT NULL
      AND ${sessions.state} <> 'CANCELLED')`
}

/**
 * `endsAt`, or null when that play is one Kith has: in or beside a session on the calendar, or one
 * its GM said never happened. The column refuses a null, and the batch goes with it (`unlessTaken`).
 */
function unlessKnown(campaignId: string, startsAt: number, endsAt: number) {
  const { auditLog, sessions } = schema
  return sql<number>`CASE WHEN EXISTS (SELECT 1 FROM ${sessions}
    WHERE ${sessions.campaignId} = ${campaignId}
      AND ${sessions.startsAt} < ${endsAt + NEAR} AND ${sessions.endsAt} > ${startsAt - NEAR}
      AND (${sessions.state} <> 'CANCELLED' OR EXISTS (SELECT 1 FROM ${auditLog}
        WHERE ${auditLog.targetType} = 'session' AND ${auditLog.targetId} = ${sessions.id}
          AND ${auditLog.action} = ${SESSION_CANCELLED_AFTER}))) THEN NULL ELSE ${endsAt} END`
}
