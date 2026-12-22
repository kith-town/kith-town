import { and, eq, sql } from 'drizzle-orm'
import { FIRST_CIRCLE_ID } from '../circles/index.ts'
import { currentPerson } from '../db/users.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PlaceChange } from '../jobs/place.ts'
import type { PersonId } from '../people.ts'
import { syncSites } from '../site-seats.ts'
import { hasPlace } from './claims.ts'
import { takeRosterSeat } from './invites.ts'
import { lastSeatChange } from './seat-record.ts'
import { settleUpcoming } from './starting.ts'

/**
 * What follows from somebody's place at a campaign (`PLACE_JOB`). One held
 * while they were outside its Discord server, at a campaign that has started
 * without them, is a seat on its roster now, as it would have been when it
 * started: not past its seats, and not for somebody taken off since. Then its
 * linked game sites have them, or don't, as Kith does.
 */
export async function settlePlace(env: Env, payload: Record<string, unknown>): Promise<void> {
  const { campaignId, change, ...named } = payload as {
    userId?: PersonId
    campaignId?: string
    change?: PlaceChange
  }
  if (!named.userId || !campaignId) throw new Error('a place names a person and a campaign')
  const userId = await currentPerson(env, named.userId)
  const { campaigns, serverRequests, signups } = schema
  const held = await db(env)
    .select({ state: campaigns.state, characterName: signups.characterName })
    .from(campaigns)
    .innerJoin(signups, and(eq(signups.targetId, campaigns.id), eq(signups.userId, userId)))
    // Not for one still waiting at the server's door; nor let in and not there yet, who can't
    // see its channel and would count as "in" every week (`joinAsPlayer`); nor turned away,
    // however they got in since: a game under way is not one they are put on unasked.
    .where(
      and(
        eq(campaigns.id, campaignId),
        hasPlace(),
        sql`NOT EXISTS (SELECT 1 FROM ${serverRequests}
          WHERE ${serverRequests.userId} = ${userId}
            AND (${serverRequests.state} = 'declined'
              OR ${serverRequests.state} = 'approved' AND ${serverRequests.joinedAt} IS NULL)
            AND ${serverRequests.circleId} = coalesce(${campaigns.circleId}, ${FIRST_CIRCLE_ID}))`
      )
    )
    .get()
  if (held && held.state !== 'FORMING' && held.state !== 'CONCLUDED') {
    const last = await lastSeatChange(env, campaignId, userId)
    // Whoever came back since is on record as put on it.
    if (
      last?.action !== 'member.remove' &&
      (await takeRosterSeat(env, campaignId, userId, held.characterName, 'invite', true))
    )
      // What they said about sessions to come, as a guest, counts now.
      await settleUpcoming(env, campaignId, 'leave')
  }
  await syncSites(env, campaignId, userId, { change })
}
