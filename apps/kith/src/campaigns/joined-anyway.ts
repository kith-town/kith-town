import { and, eq } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'

/** Following an invite answers an ask of theirs that was waiting, with nothing left to tell them. */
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
}
