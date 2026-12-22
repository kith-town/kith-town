import type { PersonId } from '../../people.ts'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import type { Env } from '../../env.ts'
import { db, schema } from '../../db/index.ts'
import { SETTING_KEYS, SETTING_DEFAULTS, getSetting } from '../../db/settings.ts'
import { HOME_CIRCLE, circleOf } from '../../circles/index.ts'
import { personFrom } from '../../hub/people.ts'
import type { Circle, CircleRole, Me } from './schemas.ts'

/**
 * Who the viewer is and the circles they belong to: the ones they run as GM
 * (their own), the ones whose
 * tables they sit at or are signed up to, and the home circle, whose server
 * everybody who signs in is let into.
 *
 * Undefined for somebody Kith has no row for: a cookie outliving its account.
 */
export async function meFor(env: Env, userId: PersonId): Promise<Me | undefined> {
  const d = db(env)
  const user = await d.select().from(schema.users).where(eq(schema.users.id, userId)).get()
  if (!user) return undefined

  const ids = [...(await tiedCircleIds(env, userId))]
  const rows = await d.select().from(schema.circles).where(inArray(schema.circles.id, ids)).all()
  const sorted = rows.sort((a, b) => a.name.localeCompare(b.name))
  const circles = await Promise.all(sorted.map(row => circleView(env, row, userId)))
  return { user: personFrom(user), circles }
}

/** One circle as the viewer sees it, or undefined when it isn't theirs or they have no account. */
export async function circleFor(
  env: Env,
  circleId: string,
  userId: PersonId
): Promise<Circle | undefined> {
  const d = db(env)
  if (
    !(await d
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .get())
  ) {
    return undefined
  }
  const row = await d.select().from(schema.circles).where(eq(schema.circles.id, circleId)).get()
  if (!row) return undefined
  return (await tiedCircleIds(env, userId)).has(circleId) ? circleView(env, row, userId) : undefined
}

async function circleView(
  env: Env,
  row: typeof schema.circles.$inferSelect,
  userId: PersonId
): Promise<Circle> {
  const timezone = await getSetting<string>(env, SETTING_KEYS.timezone, row.id)
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    timezone: timezone ?? SETTING_DEFAULTS[SETTING_KEYS.timezone],
    timezoneSet: timezone !== undefined,
    role: roleIn(row, userId),
    staging: row.staging === 1,
    connected: row.guildId !== null
  }
}

/** Owner (the circle's GM) or member: Kith has no role between them. */
function roleIn(row: typeof schema.circles.$inferSelect, userId: PersonId): CircleRole {
  return row.ownerUserId === userId ? 'owner' : 'member'
}

/** The circles somebody has a tie to that Kith stores: owned, a seat, a signup, and the home circle. */
export async function tiedCircleIds(env: Env, userId: PersonId): Promise<Set<string>> {
  const d = db(env)
  const [owned, seats, signups] = await Promise.all([
    d
      .select({ id: schema.circles.id })
      .from(schema.circles)
      .where(eq(schema.circles.ownerUserId, userId))
      .all(),
    d
      .select({ circleId: schema.campaigns.circleId })
      .from(schema.campaignMembers)
      .innerJoin(schema.campaigns, eq(schema.campaignMembers.campaignId, schema.campaigns.id))
      .where(and(eq(schema.campaignMembers.userId, userId), isNull(schema.campaigns.offAt)))
      .all(),
    signupCircles(env, userId)
  ])
  return new Set([HOME_CIRCLE, ...owned.map(r => r.id), ...seats.map(circleOf), ...signups])
}

/** The circles of the forming campaigns somebody is signed up to. */
async function signupCircles(env: Env, userId: PersonId): Promise<string[]> {
  const d = db(env)
  const rows = await d
    .select({ type: schema.signups.targetType, id: schema.signups.targetId })
    .from(schema.signups)
    .where(eq(schema.signups.userId, userId))
    .all()
  const campaignIds = rows.filter(r => r.type === 'campaign_forming').map(r => r.id)
  if (campaignIds.length === 0) return []
  const campaigns = await d
    .select({ circleId: schema.campaigns.circleId })
    .from(schema.campaigns)
    .where(and(inArray(schema.campaigns.id, campaignIds), isNull(schema.campaigns.offAt)))
    .all()
  return campaigns.map(circleOf)
}
