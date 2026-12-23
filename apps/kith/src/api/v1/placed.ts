import type { Env } from '../../env.ts'
import type { PersonId } from '../../people.ts'

/**
 * Whether somebody plays in, runs, signed up for or asked to join any campaign,
 * one no list shows them included. Not one they were told no by, nor one that started
 * without them.
 */
export async function isPlaced(env: Env, userId: PersonId): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT EXISTS (SELECT 1 FROM campaign_members WHERE user_id = ?1)
      OR EXISTS (SELECT 1 FROM signups s JOIN campaigns c ON c.id = s.target_id
        WHERE s.user_id = ?1 AND s.target_type = 'campaign_forming'
          AND s.state IN ('in', 'waitlisted', 'interested') AND c.state = 'FORMING' AND c.off_at IS NULL)
      OR EXISTS (SELECT 1 FROM join_requests r JOIN campaigns c ON c.id = r.campaign_id
        WHERE r.user_id = ?1 AND r.state = 'pending' AND c.state <> 'CONCLUDED' AND c.off_at IS NULL)
      AS placed`
  )
    .bind(userId)
    .first<{ placed: number }>()
  return row?.placed === 1
}
