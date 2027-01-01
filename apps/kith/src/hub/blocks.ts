import { and, eq, sql } from 'drizzle-orm'
import { answerAsk, mayAnswer } from '../campaigns/join-requests.ts'
import { FIRST_CIRCLE_ID } from '../circles/first.ts'
import { blocks } from '../db/block-table.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { hasBlocked, keptApart } from './kept-apart.ts'
import { personFrom } from './people.ts'

/**
 * Blocking somebody. It works both ways whoever did it: neither sees, asks to join, or is put in
 * a campaign the other runs. A campaign they are both in already stays as it is, and the page
 * names those, so its GM can take them off or whoever blocked can leave.
 *
 * It is private. Only whoever blocked reads the row; the other is never told, and what they are
 * refused says nothing of a block.
 */

/** The campaigns somebody is in, signed up to or runs the circle of: `?N` is them. */
const inOrRuns = (who: string) =>
  `SELECT campaign_id AS id FROM campaign_members WHERE user_id = ${who}
   UNION SELECT target_id FROM signups
     WHERE target_type = 'campaign_forming' AND user_id = ${who} AND state <> 'out'
   UNION SELECT c.id FROM campaigns c JOIN circles o ON o.id = coalesce(c.circle_id, '${FIRST_CIRCLE_ID}')
     WHERE o.owner_user_id = ${who}`

/**
 * Whether somebody has come across the other here: in a campaign together, asking to join theirs,
 * or the GM of one anybody can see. Else an id would be enough to learn whose it is.
 */
async function hasMet(env: Env, person: PersonId, other: PersonId): Promise<boolean> {
  const row = await env.DB.prepare(
    `WITH mine AS (${inOrRuns('?1')}), theirs AS (${inOrRuns('?2')})
     SELECT 1 FROM mine WHERE id IN (SELECT id FROM theirs)
       OR id IN (SELECT campaign_id FROM join_requests WHERE user_id = ?2)
     UNION ALL
     SELECT 1 FROM campaign_members m JOIN campaigns c ON c.id = m.campaign_id
       WHERE m.user_id = ?2 AND m.role = 'gm' AND c.visibility = 'public' AND c.off_at IS NULL
     LIMIT 1`
  )
    .bind(person, other)
    .first()
  return row !== null
}

export interface Blocked {
  person: { id: string; name: string; avatarUrl: string | null }
  /** Campaigns the two are both in still, which a block leaves alone. */
  together: { id: string; name: string }[]
}

/**
 * What stands for somebody blocked whose account is gone. Their row keeps their Discord id, so the
 * block holds if they come back, and that id is not for whoever blocked them to read.
 */
const GONE = /^left-(\d+)$/

/** Everybody somebody blocked, the latest first. */
export async function blockedBy(env: Env, person: PersonId): Promise<Blocked[]> {
  const { results: shared } = await env.DB.prepare(
    `WITH seats AS (
       SELECT campaign_id AS id, user_id FROM campaign_members
       UNION SELECT target_id, user_id FROM signups
         WHERE target_type = 'campaign_forming' AND state IN ('in', 'waitlisted')
     )
     SELECT b.blocked_id AS other, c.id, c.name FROM blocks b
       JOIN seats mine ON mine.user_id = b.user_id
       JOIN seats theirs ON theirs.user_id = b.blocked_id AND theirs.id = mine.id
       JOIN campaigns c ON c.id = mine.id
     WHERE b.user_id = ?1 AND c.state <> 'CONCLUDED' AND c.off_at IS NULL
     ORDER BY c.name`
  )
    .bind(person)
    .all<{ other: string; id: string; name: string }>()
  const rows = await db(env)
    .select({
      blockedId: blocks.blockedId,
      at: blocks.createdAt,
      row: sql<number>`${blocks}.rowid`,
      user: schema.users
    })
    .from(blocks)
    .leftJoin(schema.users, eq(schema.users.id, blocks.blockedId))
    .where(eq(blocks.userId, person))
    .all()
  return rows
    .sort((a, b) => b.at - a.at)
    .map(({ blockedId, row, user }) => ({
      person: user
        ? personFrom(user)
        : { id: `left-${row}`, name: 'Somebody who left Kith.town', avatarUrl: null },
      together: shared.filter(one => one.other === blockedId).map(({ id, name }) => ({ id, name }))
    }))
}

/**
 * Block somebody. An ask of theirs still waiting that is yours to answer is answered "not this
 * time", whoever runs the campaign, and yours at a campaign of theirs is taken back.
 */
export async function block(
  env: Env,
  person: PersonId,
  other: PersonId
): Promise<'blocked' | 'unknown' | 'self'> {
  if (person === other) return 'self'
  const d = db(env)
  const { campaigns, joinRequests } = schema
  const waiting = (who: PersonId) =>
    d
      .select({ ask: joinRequests, campaign: campaigns })
      .from(joinRequests)
      .innerJoin(campaigns, eq(campaigns.id, joinRequests.campaignId))
      .where(and(eq(joinRequests.userId, who), eq(joinRequests.state, 'pending')))
      .all()
  const theirs = await waiting(other)
  const yours = await Promise.all(theirs.map(facts => mayAnswer(env, facts, person)))
  const toAnswer = theirs.filter((_, at) => yours[at])
  if (
    toAnswer.length === 0 &&
    !(await hasMet(env, person, other)) &&
    !(await hasBlocked(env, person, other))
  )
    return 'unknown'
  await d.insert(blocks).values({ userId: person, blockedId: other }).onConflictDoNothing()
  for (const { ask } of toAnswer) await answerAsk(env, ask.id, 'decline', person)
  const [mine, outOfTheirs] = await Promise.all([waiting(person), keptApart(env, person)])
  for (const { ask } of mine)
    if (outOfTheirs.has(ask.campaignId))
      await d
        .delete(joinRequests)
        .where(and(eq(joinRequests.id, ask.id), eq(joinRequests.state, 'pending')))
  return 'blocked'
}

/** Take a block back, by their id or what `blockedBy` gave in its place. Nobody is put back. */
export async function unblock(env: Env, person: PersonId, other: string): Promise<void> {
  const gone = GONE.exec(other)?.[1]
  await db(env)
    .delete(blocks)
    .where(
      and(
        eq(blocks.userId, person),
        gone ? sql`${blocks}.rowid = ${Number(gone)}` : eq(blocks.blockedId, other as PersonId)
      )
    )
}
