import { discordIdIn, type PersonId } from '../people.ts'
import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import { FIRST_CIRCLE_ID } from '../circles/index.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import { type Person, defaultAvatarUrl, personFrom } from './people.ts'

/**
 * A circle's people for its Circle page and its setting pickers: its GM (the
 * owner, who runs it; Kith has no role between GM and player) and everybody
 * else seated at its tables. Who may read them is `canAct` on the circle,
 * asked by the route.
 */
export interface CirclePeople {
  owner: Person | null
  /** People at the circle's tables other than its GM: the quick picks. */
  people: Person[]
}

/** People by id: Kith's own row where it has one, a plain Discord id where it doesn't. */
async function people(env: Env, ids: PersonId[]): Promise<Person[]> {
  if (ids.length === 0) return []
  // D1 binds at most 100 values a statement, and a circle can be bigger.
  const rows: (typeof schema.users.$inferSelect)[] = []
  for (let i = 0; i < ids.length; i += 90) {
    rows.push(
      ...(await db(env)
        .select()
        .from(schema.users)
        .where(inArray(schema.users.id, ids.slice(i, i + 90)))
        .all())
    )
  }
  const byId = new Map(rows.map(r => [r.id, r]))
  return ids.map(id => {
    const row = byId.get(id)
    return row
      ? personFrom(row)
      : { id, name: `Discord user ${id}`, avatarUrl: defaultAvatarUrl(discordIdIn(id)) }
  })
}

export async function circlePeople(env: Env, circleId: string): Promise<CirclePeople> {
  const d = db(env)
  const circle = await d
    .select({ ownerUserId: schema.circles.ownerUserId })
    .from(schema.circles)
    .where(eq(schema.circles.id, circleId))
    .get()

  // Everybody seated at the circle's tables, by a join rather than a list of
  // ids (D1 binds at most 100 values). A campaign with no circle is the first's (circleOf).
  const inCircle =
    circleId === FIRST_CIRCLE_ID
      ? or(eq(schema.campaigns.circleId, circleId), isNull(schema.campaigns.circleId))
      : eq(schema.campaigns.circleId, circleId)
  const seated = (
    await d
      .selectDistinct({ userId: schema.campaignMembers.userId })
      .from(schema.campaignMembers)
      .innerJoin(schema.campaigns, eq(schema.campaignMembers.campaignId, schema.campaigns.id))
      .where(and(inCircle, isNull(schema.campaigns.offAt)))
      .all()
  ).filter(r => r.userId !== circle?.ownerUserId)

  const [owner, seatedPeople] = await Promise.all([
    circle?.ownerUserId ? people(env, [circle.ownerUserId]) : Promise.resolve([]),
    people(
      env,
      seated.map(r => r.userId)
    )
  ])
  return {
    owner: owner[0] ?? null,
    people: seatedPeople.sort((a, b) => a.name.localeCompare(b.name))
  }
}
