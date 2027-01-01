import { and, eq, gte, isNull, sql } from 'drizzle-orm'
import { placesAt } from '../campaigns/claims.ts'
import { notGhost } from '../campaigns/ghosts.ts'
import { db, schema } from '../db/index.ts'
import { unreadRecaps } from '../db/news-table.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'

/** Who a GM's recap is for: the campaign's players, and while it is forming whoever has a place. */
export async function recapReaders(
  env: Env,
  campaignId: string,
  author: PersonId
): Promise<PersonId[]> {
  const { campaignMembers } = schema
  const [seated, places] = await Promise.all([
    db(env)
      .select({ userId: campaignMembers.userId })
      .from(campaignMembers)
      .where(
        and(
          eq(campaignMembers.campaignId, campaignId),
          eq(campaignMembers.role, 'player'),
          notGhost
        )
      )
      .all(),
    placesAt(env, [campaignId])
  ])
  const people = new Set([...seated, ...places].map(({ userId }) => userId))
  people.delete(author)
  return [...people]
}

/** A new recap waits in each of their Inboxes. `unless` is a job that says it was put there before. */
export async function recapUnread(
  env: Env,
  logId: number,
  people: readonly PersonId[],
  unless: string
): Promise<void> {
  await db(env)
    .insert(unreadRecaps)
    .select(
      sql`SELECT ${logId}, value FROM json_each(${JSON.stringify(people)})
        WHERE value IN (SELECT person_id FROM users)
          AND NOT EXISTS (SELECT 1 FROM jobs WHERE id = ${unless})`
    )
    .onConflictDoNothing()
}

/** The recaps waiting for them to read, written since `since`, of campaigns they are still in. */
export async function recapsToRead(env: Env, person: PersonId, since: number) {
  const { campaigns, sessionLogs, sessions } = schema
  const rows = await db(env)
    .select({ log: sessionLogs, session: sessions, campaign: campaigns })
    .from(unreadRecaps)
    .innerJoin(sessionLogs, eq(sessionLogs.id, unreadRecaps.logId))
    .innerJoin(sessions, eq(sessions.id, sessionLogs.sessionId))
    .innerJoin(campaigns, eq(campaigns.id, sessions.campaignId))
    .where(
      and(
        eq(unreadRecaps.userId, person),
        gte(sessionLogs.createdAt, since),
        isNull(campaigns.offAt)
      )
    )
    .all()
  const mine = await Promise.all(
    rows.map(async row =>
      (await recapReaders(env, row.campaign.id, row.log.author as PersonId)).includes(person)
    )
  )
  return rows.filter((_, n) => mine[n])
}

/** They said Got it. Whether it was waiting. */
export async function readRecap(env: Env, person: PersonId, logId: number): Promise<boolean> {
  const read = await db(env)
    .delete(unreadRecaps)
    .where(and(eq(unreadRecaps.logId, logId), eq(unreadRecaps.userId, person)))
    .returning({ logId: unreadRecaps.logId })
  return read.length > 0
}
