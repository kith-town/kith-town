import type { PersonId } from '../people.ts'
import { and, eq, inArray } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { isAtTable } from '../campaigns/claims.ts'
import { db, schema } from '../db/index.ts'

/**
 * Who counts as "the people on it" for `members` visibility: a campaign's
 * roster or its signups, whoever is waitlisted among them. Not somebody only
 * Interested, whom nobody has let in (Jrvs, 2026-12-22). The listing reads the same rows;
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
        inArray(schema.signups.state, ['in', 'waitlisted'])
      )
    )
    .get()
  return claim !== undefined || onRoster(env, id, userId)
}

/** The table kind links and pages are stored under. */
export function targetType(_kind: 'campaign'): 'campaign' {
  return 'campaign'
}

/**
 * Who a game's calendar is for: the players actually in it. A campaign's
 * roster, or a place while it is still forming (`isAtTable`). Interested and
 * waitlisted are not in yet, so they get no feed link.
 */
export async function isPlayingIn(
  env: Env,
  _kind: 'campaign',
  id: string,
  userId: PersonId | undefined
): Promise<boolean> {
  return userId !== undefined && (await isAtTable(env, id, userId))
}

/**
 * Whose days decide a campaign's dates: its roster, without its ghosts, or the
 * people with a place while it forms.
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
