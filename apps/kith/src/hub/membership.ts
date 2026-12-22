import type { PersonId } from '../people.ts'
import { and, eq, inArray, ne } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { isAtTable } from '../campaigns/claims.ts'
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
 * roster, or a place while it is still forming (`isAtTable`), or a signup still
 * In once it started, from somebody let into the server since. Interested and
 * waitlisted are not in yet, so they get no feed link.
 */
export async function isPlayingIn(
  env: Env,
  _kind: 'campaign',
  id: string,
  userId: PersonId | undefined
): Promise<boolean> {
  if (!userId) return false
  if (await isAtTable(env, id, userId)) return true
  const seat = await db(env)
    .select({ userId: schema.signups.userId })
    .from(schema.signups)
    .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.signups.targetId))
    .where(
      and(
        eq(schema.signups.targetType, 'campaign_forming'),
        eq(schema.signups.targetId, id),
        eq(schema.signups.userId, userId),
        eq(schema.signups.state, 'in'),
        ne(schema.campaigns.state, 'FORMING')
      )
    )
    .get()
  return seat !== undefined && !(await isProvisional(env, userId, await circleOfCampaign(env, id)))
}

/**
 * Whose days decide a campaign's dates: its roster, without its ghosts, or the
 * people with a place while it forms. Narrower than `isPlayingIn`, whose signup
 * still In outlasts being taken off the roster.
 */
export async function isCounted(
  env: Env,
  campaignId: string,
  userId: PersonId | undefined
): Promise<boolean> {
  if (!userId || !(await isAtTable(env, campaignId, userId))) return false
  const { campaignMembers } = schema
  const ghost = await db(env)
    .select({ userId: campaignMembers.userId })
    .from(campaignMembers)
    .where(
      and(
        eq(campaignMembers.campaignId, campaignId),
        eq(campaignMembers.userId, userId),
        eq(campaignMembers.ghost, 1)
      )
    )
    .get()
  return ghost === undefined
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
