import type { PersonId } from '../people.ts'
import { and, eq, inArray } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { isProvisional } from './server-door.ts'
import { circleOfCampaign } from '../circles/index.ts'

/**
 * Who counts as "the people on it" for `members` visibility: a campaign's
 * roster or live forming signups (In or Interested, and not held for somebody
 * still waiting to be let into the server). The listing reads the same rows;
 * this is the same answer for links and pages.
 */
export async function isMemberOf(
  env: Env,
  _kind: 'campaign',
  id: string,
  userId: PersonId | undefined
): Promise<boolean> {
  if (!userId) return false
  const claim = await db(env)
    .select({ userId: schema.signups.userId })
    .from(schema.signups)
    .where(
      and(
        eq(schema.signups.targetType, 'campaign_forming'),
        eq(schema.signups.targetId, id),
        eq(schema.signups.userId, userId),
        inArray(schema.signups.state, ['in', 'waitlisted', 'interested'])
      )
    )
    .get()
  // A signup held for somebody still waiting to be let into the server is a
  // place, not membership: members-only pages wait until they're in.
  if (claim && !(await isProvisional(env, userId, await circleOfCampaign(env, id)))) return true
  return onRoster(env, id, userId)
}

/** The table kind links and pages are stored under. */
export function targetType(_kind: 'campaign'): 'campaign' {
  return 'campaign'
}

/**
 * Who a game's calendar is for: the players actually in it. A campaign's
 * roster, or an In signup while it is still forming. Interested and
 * waitlisted are not in yet, so they get no feed link.
 */
export async function isPlayingIn(
  env: Env,
  _kind: 'campaign',
  id: string,
  userId: PersonId | undefined
): Promise<boolean> {
  if (!userId) return false
  const seat = await db(env)
    .select({ userId: schema.signups.userId })
    .from(schema.signups)
    .where(
      and(
        eq(schema.signups.targetType, 'campaign_forming'),
        eq(schema.signups.targetId, id),
        eq(schema.signups.userId, userId),
        eq(schema.signups.state, 'in')
      )
    )
    .get()
  if (seat && !(await isProvisional(env, userId, await circleOfCampaign(env, id)))) return true
  return onRoster(env, id, userId)
}

async function onRoster(env: Env, campaignId: string, userId: PersonId): Promise<boolean> {
  const member = await db(env)
    .select({ userId: schema.campaignMembers.userId })
    .from(schema.campaignMembers)
    .where(
      and(
        eq(schema.campaignMembers.campaignId, campaignId),
        eq(schema.campaignMembers.userId, userId)
      )
    )
    .get()
  return member !== undefined
}
