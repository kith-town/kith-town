import { and, eq, ne } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import { rearmStatement } from '../jobs/arm.ts'
import { placeJob } from '../jobs/place.ts'
import type { PersonId } from '../people.ts'
import type { Site } from '../sites.ts'
import { toldOnSites } from './claims.ts'
import { forgetPlace, leaveForming } from './forming-signup.ts'
import { giveUpSignup, LastGm, removeMember } from './roster-write.ts'
import { comesOff, keptOff, takenOff } from './seat-record.ts'
import { dropLostAnswers, settleUpcoming } from './starting.ts'

/**
 * `left`; `unqueued` for one whose place never counted (queued or Interested), so no
 * game site is told; `not-there` when they held no place; `runs` for whoever runs the
 * table, who hands it on or ends it instead; `ended` for one that is over,
 * whose roster is its record.
 */
export type Left = 'left' | 'unqueued' | 'not-there' | 'runs' | 'ended'

/**
 * Take a player off a table: its roster, and its signups. By themselves
 * (`actor` is them) they may come back with an invite. Taken off by whoever
 * runs it, the audit row says so and an invite seats them no more
 * (`joinAsPlayer`), for a signup as for a roster seat; `via` is the game site
 * its GM did it on, whose own invite still may.
 */
export async function leaveTable(
  env: Env,
  campaignId: string,
  userId: PersonId,
  { actor, via }: { actor: PersonId; via?: Site | undefined }
): Promise<Left> {
  const d = db(env)
  const { campaignMembers, campaigns, signups } = schema
  const campaign = await d
    .select({ state: campaigns.state, kind: campaigns.kind })
    .from(campaigns)
    .where(eq(campaigns.id, campaignId))
    .get()
  if (!campaign) return 'not-there'
  const seat = await d
    .select({ role: campaignMembers.role })
    .from(campaignMembers)
    .where(and(eq(campaignMembers.campaignId, campaignId), eq(campaignMembers.userId, userId)))
    .get()
  if (seat?.role === 'gm') return 'runs'
  const claim = await d
    .select({ state: signups.state })
    .from(signups)
    .where(
      and(
        eq(signups.targetType, 'campaign_forming'),
        eq(signups.targetId, campaignId),
        eq(signups.userId, userId),
        ne(signups.state, 'out')
      )
    )
    .get()
  if (!seat && !claim) {
    // Its GM took them off on the site, though Kith never had them: its own invite is not to
    // seat them either.
    if (via && actor !== userId && !(await keptOff(env, campaignId, userId)))
      await takenOff(d, campaignId, userId, { actor, via }, {})
    return 'not-there'
  }
  if (campaign.state === 'CONCLUDED') return 'ended'
  // Interest withdrawn is no leaving (`leaveForming`).
  const comesOffIt = claim?.state !== 'interested' || actor !== userId
  const told = seat !== undefined || (comesOffIt && (await toldOnSites(env, campaignId, userId)))
  // The signup before the seat, so `removeMember` finds them without a place and drops their
  // answers. Started already, nobody queues for it, so it is only given up; and if that was a
  // moment ago the start may have seated them, so `removeMember` looks for itself.
  if (
    claim &&
    (await leaveForming(env, campaignId, userId, seat ? null : { actor, via })) === 'not-forming'
  ) {
    // A running table counts a guest's answer too, so theirs go here when no seat takes them.
    await d.batch([
      giveUpSignup(d, campaignId, userId),
      forgetPlace(d, campaignId, userId),
      ...(seat || !comesOffIt
        ? []
        : await comesOff(env, d, campaignId, userId, { actor, via }, { signup: claim.state })),
      ...dropLostAnswers(env, campaignId, userId, { ahead: true }),
      ...(told && !seat ? [rearmStatement(d, [placeJob(userId, campaignId, 'gaveUp')])] : [])
    ])
    if (!seat) await settleUpcoming(env, campaignId, 'leave')
  }
  try {
    await removeMember(env, campaignId, userId, actor, { via, keepGm: campaign.kind === 'run' })
  } catch (error) {
    // Made its only GM a moment ago.
    if (error instanceof LastGm) return 'runs'
    throw error
  }
  return told ? 'left' : 'unqueued'
}
