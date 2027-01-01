import { and, eq } from 'drizzle-orm'
import { FIRST_CIRCLE_ID } from '../circles/first.ts'
import { blocks } from '../db/block-table.ts'
import { db } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'

/** What a block (`./blocks.ts`) keeps somebody out of: asked wherever campaigns are shown or joined. */

/** Who blocked: the person asking, or whoever runs the campaign. Both is theirs to hear as their own. */
type Whose = 'mine' | 'theirs'

/**
 * The campaigns a block keeps somebody out of. Whoever runs one is its GMs, or its circle's GM
 * where it has none, as one brought over from a game site.
 */
export async function keptApart(env: Env, person: PersonId): Promise<ReadonlyMap<string, Whose>> {
  const { results } = await env.DB.prepare(
    `WITH other AS (
       SELECT blocked_id AS id, 'mine' AS whose FROM blocks WHERE user_id = ?1
       UNION SELECT user_id, 'theirs' FROM blocks WHERE blocked_id = ?1
     )
     SELECT m.campaign_id AS id, other.whose FROM other
       JOIN campaign_members m ON m.user_id = other.id AND m.role = 'gm'
     UNION
     SELECT c.id, other.whose FROM other
       JOIN circles o ON o.owner_user_id = other.id
       JOIN campaigns c ON coalesce(c.circle_id, ?2) = o.id
       WHERE NOT EXISTS (SELECT 1 FROM campaign_members m WHERE m.campaign_id = c.id AND m.role = 'gm')
     ORDER BY 2 DESC`
  )
    .bind(person, FIRST_CIRCLE_ID)
    .all<{ id: string; whose: Whose }>()
  // 'theirs' sorts first, so where both did, 'mine' is what is kept.
  return new Map(results.map(row => [row.id, row.whose]))
}

/** Whether `person` blocked `other`. */
export async function hasBlocked(env: Env, person: PersonId, other: PersonId): Promise<boolean> {
  const row = await db(env)
    .select({ id: blocks.blockedId })
    .from(blocks)
    .where(and(eq(blocks.userId, person), eq(blocks.blockedId, other)))
    .get()
  return row !== undefined
}
