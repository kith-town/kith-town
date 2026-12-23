import { and, eq } from 'drizzle-orm'
import { circleOfCampaign } from '../circles/index.ts'
import { currentPerson } from '../db/users.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import { inviteJob } from '../jobs/invite.ts'
import { rearm } from '../jobs/arm.ts'
import type { PlaceNews } from '../jobs/place.ts'
import type { PersonId } from '../people.ts'
import { syncSites } from '../site-seats.ts'
import { hasPlace } from './claims.ts'
import { takeRosterSeat } from './invites.ts'
import { placeSettled } from './join-requests.ts'
import { lastSeatChange } from './seat-record.ts'
import { settleUpcoming } from './starting.ts'

/**
 * What follows from somebody's place at a campaign (`PLACE_JOB`), taken or given up. A
 * signup that landed as it started is a seat on its roster: not past its seats,
 * and not for somebody taken off since. An ask of theirs is answered, and a seat
 * off the waitlist is news to them. They are invited to its circle's Discord server, or an
 * invite they never used is taken back. Then its linked game sites have them, or
 * don't, as Kith does.
 */
export async function settlePlace(env: Env, payload: Record<string, unknown>): Promise<void> {
  const { campaignId, change, ...named } = payload as {
    userId?: PersonId
    campaignId?: string
    change?: PlaceNews
  }
  if (!named.userId || !campaignId) throw new Error('a place names a person and a campaign')
  const userId = await currentPerson(env, named.userId)
  // No new place, so no invite to the circle's server, which they may have left since.
  if (change === 'linked') return syncSites(env, campaignId, userId)
  const { campaigns, signups } = schema
  const held = await db(env)
    .select({ state: campaigns.state })
    .from(campaigns)
    .innerJoin(signups, and(eq(signups.targetId, campaigns.id), eq(signups.userId, userId)))
    .where(and(eq(campaigns.id, campaignId), hasPlace()))
    .get()
  if (held && held.state !== 'FORMING' && held.state !== 'CONCLUDED') {
    const last = await lastSeatChange(env, campaignId, userId)
    // Whoever came back since is on record as put on it.
    if (
      last?.action !== 'member.remove' &&
      (await takeRosterSeat(env, campaignId, userId, 'invite', true))
    )
      // What they said about sessions to come, as a guest, counts now.
      await settleUpcoming(env, campaignId, 'leave')
  }
  await placeSettled(env, campaignId, userId)
  await rearm(db(env), [inviteJob(userId, await circleOfCampaign(env, campaignId))])
  await syncSites(env, campaignId, userId, { change })
}
