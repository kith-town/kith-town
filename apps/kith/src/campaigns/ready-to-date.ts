import { sql } from 'drizzle-orm'
import { CAMPAIGN_NO_DATE } from '../db/audit.ts'
import { db, schema } from '../db/index.ts'
import { FIRST_CIRCLE_ID } from '../db/schema.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'

/** How many players make a group worth asking for a date. One with fewer seats is a group once they are taken. */
const ENOUGH = 2

export interface ReadyToDate {
  id: string
  name: string
  circleId: string
  players: number
  /** When enough of them had joined, unix seconds. */
  at: number
}

/**
 * The campaigns somebody GMs whose players have joined with no date in sight: the next move is
 * theirs, and nothing else says so. Offered once. It goes when they say not now, and for good
 * once the campaign has ever had a session or a date poll, whatever came of it: they know how by then.
 */
export async function readyToDate(env: Env, gm: PersonId): Promise<ReadyToDate[]> {
  const { results } = await env.DB.prepare(
    `WITH theirs AS (
       SELECT c.id, c.name, c.capacity, coalesce(c.circle_id, ?2) AS circle_id
       FROM campaign_members g JOIN campaigns c ON c.id = g.campaign_id
       WHERE g.user_id = ?1 AND g.role = 'gm' AND g.ghost = 0
         AND c.state = 'FORMING' AND c.off_at IS NULL AND c.staging = 0
         AND (c.recurrence_anchor IS NULL OR c.interval_weeks IS NULL)
         AND NOT EXISTS (SELECT 1 FROM circles o WHERE o.id = c.circle_id AND o.staging = 1)
         AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.campaign_id = c.id)
         AND NOT EXISTS (SELECT 1 FROM date_polls p WHERE p.campaign_id = c.id)
         AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.target_type = 'campaign'
           AND a.target_id = c.id AND a.action = ?3 AND a.actor_user_id = ?1)
     ), joined AS (
       SELECT m.campaign_id, m.user_id, m.joined_at AS at FROM campaign_members m
       WHERE m.role = 'player' AND m.ghost = 0
       UNION ALL
       SELECT s.target_id, s.user_id, s.created_at FROM signups s
       WHERE s.target_type = 'campaign_forming' AND s.state = 'in'
         AND NOT EXISTS (SELECT 1 FROM campaign_members r
           WHERE r.campaign_id = s.target_id AND r.user_id = s.user_id)
     ), counted AS (
       SELECT t.*, j.at, row_number() OVER (PARTITION BY t.id ORDER BY j.at, j.user_id) AS nth,
         count(*) OVER (PARTITION BY t.id) AS players
       FROM theirs t JOIN joined j ON j.campaign_id = t.id
       JOIN users u ON u.discord_id = j.user_id AND u.off_at IS NULL
     )
     SELECT id, name, circle_id, players, at FROM counted
     WHERE nth = max(1, min(?4, coalesce(capacity, ?4)))`
  )
    .bind(gm, FIRST_CIRCLE_ID, CAMPAIGN_NO_DATE, ENOUGH)
    .all<{ id: string; name: string; circle_id: string; players: number; at: number }>()
  return results.map(({ circle_id: circleId, ...row }) => ({ ...row, circleId }))
}

/** Not now: the Inbox doesn't offer it again. False when it isn't waiting on them. */
export async function declineDate(env: Env, campaignId: string, gm: PersonId): Promise<boolean> {
  if (!(await readyToDate(env, gm)).some(row => row.id === campaignId)) return false
  const { auditLog } = schema
  await db(
    env
  ).run(sql`INSERT INTO ${auditLog} (id, actor_user_id, action, target_type, target_id, detail)
    VALUES (${crypto.randomUUID()}, ${gm}, ${CAMPAIGN_NO_DATE}, 'campaign', ${campaignId}, '{}')`)
  return true
}
