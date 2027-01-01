import { and, asc, eq, inArray, isNull, like } from 'drizzle-orm'
import { mintId } from '../db/ids.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { Site } from '../sites/index.ts'

/** The circle a GM's site tables go in. */
const MY_CAMPAIGNS = 'My campaigns'
/** Its names: one made before Kith said "campaign" is still "My tables". */
const CIRCLE_NAMES = [MY_CAMPAIGNS, 'My tables']

/** One Kith.town made for somebody and has never told them of: nobody is shown its name. */
export const isQuiet = (circle: { name: string; slug: string; guildId: string | null }): boolean =>
  circle.guildId === null && circle.slug.startsWith('tables-') && CIRCLE_NAMES.includes(circle.name)

/**
 * The circle a campaign somebody makes goes in when they pick none: the one they have, or
 * "My campaigns", made with their first campaign.
 */
export async function ownCircle(env: Env, person: string): Promise<string> {
  const owned = await db(env)
    .select({ id: schema.circles.id })
    .from(schema.circles)
    .where(eq(schema.circles.ownerUserId, person))
    .orderBy(asc(schema.circles.createdAt), asc(schema.circles.id))
    .get()
  return owned?.id ?? myCampaigns(env, person)
}

/**
 * The circle a GM's campaigns go in when they have named none: their own "My campaigns" (the
 * back-port made one for most site GMs), made the first time, for one made here or on a site. Never a server's circle,
 * so nobody else, organisers included, sees a table its GM
 * has not yet signed in for. Its slug is the id's mark, like the back-port's,
 * never anything of the GM's: circle pages are public, so a slug must not
 * say who made a campaign on a site. Two asks at once may each make one; the
 * oldest stays and the other, still empty, goes.
 */
export async function myCampaigns(env: Env, gm: string, site?: Site): Promise<string> {
  const d = db(env)
  const mine = and(
    eq(schema.circles.ownerUserId, gm),
    inArray(schema.circles.name, CIRCLE_NAMES),
    isNull(schema.circles.guildId),
    like(schema.circles.slug, 'tables-%')
  )
  const first = () =>
    d
      .select({ id: schema.circles.id })
      .from(schema.circles)
      .where(mine)
      .orderBy(asc(schema.circles.createdAt), asc(schema.circles.id))
      .get()
  const owned = await first()
  if (owned) return owned.id

  const id = mintId()
  // A circle somebody named "Tables …" may hold the short slug: the whole id then.
  for (const slug of [`tables-${id.slice(0, 6)}`, `tables-${id}`]) {
    const made = await d
      .insert(schema.circles)
      .values({ id, name: MY_CAMPAIGNS, slug, ownerUserId: gm })
      .onConflictDoNothing()
      .returning({ id: schema.circles.id })
    if (made[0]) break
  }
  const kept = await first()
  if (!kept) throw new Error(`No "${MY_CAMPAIGNS}" circle for ${gm}.`)
  if (kept.id !== id) {
    await d.delete(schema.circles).where(eq(schema.circles.id, id))
    return kept.id
  }
  await d.insert(schema.auditLog).values({
    id: crypto.randomUUID(),
    actorUserId: site ? null : gm,
    action: 'circle.create',
    targetType: 'circle',
    targetId: id,
    detail: { name: MY_CAMPAIGNS, ...(site ? { site } : {}) }
  })
  return id
}

/** Deletes the "My campaigns" circles of somebody who is gone, once nothing is left in them, and answers how many. */
export async function myCampaignsLeftEmpty(env: Env, person: string): Promise<number> {
  const { results } = await env.DB.prepare(
    `DELETE FROM circles
     WHERE owner_user_id = ?1 AND guild_id IS NULL
       AND name IN ('My campaigns', 'My tables') AND slug LIKE 'tables-%'
       AND NOT EXISTS (SELECT 1 FROM words WHERE circle_id = circles.id)
       AND NOT EXISTS (SELECT 1 FROM server_requests WHERE circle_id = circles.id)
       AND NOT EXISTS (SELECT 1 FROM campaigns WHERE circle_id = circles.id)
       AND NOT EXISTS (SELECT 1 FROM date_polls WHERE circle_id = circles.id)
       AND NOT EXISTS (SELECT 1 FROM surveys WHERE circle_id = circles.id)
     RETURNING id`
  )
    .bind(person)
    .all()
  return results.length
}
