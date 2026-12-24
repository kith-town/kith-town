import { db } from '../db/index.ts'
import type { Env } from '../env.ts'
import { rearm } from '../jobs/arm.ts'
import { placeJob } from '../jobs/place.ts'
import type { PersonId } from '../people.ts'
import { seatsHeldSql, takesSql } from './seats-taken.ts'

/**
 * A forming campaign takes more than it did, now that a game site with fewer seats let go of it
 * or has more: whoever waits gets a seat, in arrival order, as many as there is room for.
 */
export async function fillSeats(env: Env, campaignId: string): Promise<void> {
  const { results } = await env.DB.prepare(
    `UPDATE signups SET state = 'in', updated_at = unixepoch()
     WHERE target_type = 'campaign_forming' AND target_id = ?1 AND state = 'waitlisted'
       AND EXISTS (SELECT 1 FROM campaigns WHERE id = ?1 AND state = 'FORMING')
       AND user_id IN (SELECT s.user_id FROM signups s
         WHERE s.target_type = 'campaign_forming' AND s.target_id = ?1 AND s.state = 'waitlisted'
           AND NOT EXISTS (SELECT 1 FROM campaign_members m
             WHERE m.campaign_id = ?1 AND m.user_id = s.user_id)
         ORDER BY s.position, s.created_at
         LIMIT coalesce(max(0, ${takesSql('?1')} - ${seatsHeldSql('?1')}), -1))
     RETURNING user_id`
  )
    .bind(campaignId)
    .all<{ user_id: PersonId }>()
  if (results.length > 0)
    await rearm(
      db(env),
      results.map(({ user_id }) => placeJob(user_id, campaignId, 'counted'))
    )
}
