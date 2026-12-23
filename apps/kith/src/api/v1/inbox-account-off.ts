import type { z } from '@hono/zod-openapi'
import { FIRST_CIRCLE_ID } from '../../db/schema.ts'
import type { Env } from '../../env.ts'
import type { PersonId } from '../../people.ts'
import type { InboxItem } from './inbox-schemas.ts'

type AccountOff = Extract<z.infer<typeof InboxItem>, { kind: 'account-off' }>

/** How long it stays in view: it asks nothing, and a GM may well keep the seat for them. */
const SHOWN_SECONDS = 14 * 86_400

/**
 * Players of a campaign somebody runs whose Kith.town account was deleted
 * (`switchOff`): they keep their seat, or their place in one still
 * forming, and count as coming, until a GM takes them off. Gone once that is done, once they sign in again, or after a fortnight.
 */
export async function accountsOff(
  env: Env,
  person: PersonId,
  seconds: number
): Promise<AccountOff[]> {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.name, coalesce(c.circle_id, ?2) AS circle_id, u.off_at,
       u.discord_id AS user_id, u.username, u.global_name, m.signed_up
     FROM (
       SELECT campaign_id, user_id, 0 AS signed_up FROM campaign_members WHERE role = 'player' AND ghost = 0
       UNION
       SELECT s.target_id, s.user_id, 1 FROM signups s
       JOIN campaigns f ON f.id = s.target_id AND f.state = 'FORMING'
       WHERE s.target_type = 'campaign_forming' AND s.state = 'in'
         AND NOT EXISTS (SELECT 1 FROM campaign_members r
           WHERE r.campaign_id = s.target_id AND r.user_id = s.user_id)
     ) m
     JOIN users u ON u.discord_id = m.user_id
     JOIN campaigns c ON c.id = m.campaign_id
     WHERE u.off_at > ?3 AND m.user_id <> ?1
       AND c.off_at IS NULL AND c.state <> 'CONCLUDED' AND (
       EXISTS (SELECT 1 FROM campaign_members g
         WHERE g.campaign_id = c.id AND g.user_id = ?1 AND g.role = 'gm')
       OR EXISTS (SELECT 1 FROM circles WHERE id = coalesce(c.circle_id, ?2) AND owner_user_id = ?1))`
  )
    .bind(person, FIRST_CIRCLE_ID, seconds - SHOWN_SECONDS)
    .all<{
      id: string
      name: string
      circle_id: string
      off_at: number
      user_id: string
      username: string | null
      global_name: string | null
      signed_up: number
    }>()
  return results.map(row => ({
    kind: 'account-off' as const,
    id: `account-off:${row.id}:${row.user_id}`,
    at: row.off_at,
    circleId: row.circle_id,
    table: { id: row.id, name: row.name },
    who: row.global_name ?? row.username ?? 'Somebody',
    signedUp: row.signed_up === 1
  }))
}
