import { and, eq } from 'drizzle-orm'
import { namedInvites } from '../db/again-tables.ts'
import { type Db, db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'

/** Following an invite answers an ask of theirs that was waiting, and an invite by name, with nothing left to tell them. */
export async function joinedAnyway(
  env: Env,
  campaignId: string,
  userId: PersonId,
  place: 'in' | 'waitlisted'
): Promise<void> {
  const now = Math.floor(Date.now() / 1000)
  await db(env)
    .update(schema.joinRequests)
    .set({ state: 'approved', decidedAt: now, place, seenAt: now })
    .where(
      and(eq(schema.joinRequests.campaignId, campaignId), eq(schema.joinRequests.userId, userId))
    )
  await inviteUsed(env, campaignId, userId)
}

/** In the campaign, whichever way: an invite by name isn't there to answer again, should they leave. */
export async function inviteUsed(env: Env, campaignId: string, userId: PersonId): Promise<void> {
  await forgetInvite(db(env), campaignId, userId)
}

/** The same, for a batch: their GM adding them or taking them off answers it too. */
export const forgetInvite = (d: Db, campaignId: string, userId: PersonId) =>
  d
    .delete(namedInvites)
    .where(and(eq(namedInvites.campaignId, campaignId), eq(namedInvites.userId, userId)))
