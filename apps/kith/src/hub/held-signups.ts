import { and, eq, ne, sql } from 'drizzle-orm'
import { FIRST_CIRCLE_ID } from '../circles/index.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { ArmedJob } from '../jobs/arm.ts'
import { placeJob } from '../jobs/place.ts'
import type { PersonId } from '../people.ts'

export interface HeldSignup {
  kind: 'campaign'
  id: string
  name: string
  state: 'in' | 'waitlisted' | 'interested'
}

/** What somebody has signed up for in a circle, live, named the way the site names it. */
export async function signupsOf(
  env: Env,
  userId: PersonId,
  circleId: string
): Promise<HeldSignup[]> {
  const d = db(env)
  const rows = await d
    .select({
      targetType: schema.signups.targetType,
      targetId: schema.signups.targetId,
      state: schema.signups.state,
      campaignName: schema.campaigns.name
    })
    .from(schema.signups)
    .innerJoin(
      schema.campaigns,
      and(
        eq(schema.signups.targetType, 'campaign_forming'),
        eq(schema.signups.targetId, schema.campaigns.id)
      )
    )
    .where(
      and(
        eq(schema.signups.userId, userId),
        ne(schema.signups.state, 'out'),
        // A campaign with no circle is the first circle's (`circleOf`).
        sql`coalesce(${schema.campaigns.circleId}, ${FIRST_CIRCLE_ID}) = ${circleId}`
      )
    )
    .orderBy(schema.signups.createdAt)
    .all()
  return rows.map(row => ({
    kind: 'campaign',
    id: row.targetId,
    name: row.campaignName,
    state: row.state as HeldSignup['state']
  }))
}

/**
 * Their places in a circle count from now, let in at its server's door: armed
 * with the write that makes them, so each campaign's linked game sites hear.
 */
export async function placesHeld(
  env: Env,
  userId: PersonId,
  circleId: string
): Promise<ArmedJob[]> {
  const held = await signupsOf(env, userId, circleId)
  return held
    .filter(signup => signup.state === 'in')
    .map(({ id }) => placeJob(userId, id, 'counted'))
}
