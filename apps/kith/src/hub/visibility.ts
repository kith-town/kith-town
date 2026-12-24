import type { PersonId } from '../people.ts'
import { and, eq } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { FIRST_CIRCLE_ID, type Visibility } from '../db/schema.ts'

/**
 * Who is looking. `userId` is absent for somebody who has not signed in;
 * `organiser` is `canAct` on the site's circle, never anything the viewer holds.
 * `runs`, on the site's hub (every circle's tables, phase 14), is each circle
 * they run; without it a viewer runs the site's circle or nothing.
 */
export interface Viewer {
  userId: PersonId | undefined
  organiser: boolean
  runs?: ReadonlySet<string>
}

/** Whether the viewer runs this circle, as far as this view knows. */
export function runsCircle(viewer: Viewer, circleId: string): boolean {
  return viewer.runs ? viewer.runs.has(circleId) : viewer.organiser && circleId === FIRST_CIRCLE_ID
}

export const ANONYMOUS: Viewer = { userId: undefined, organiser: false }

/**
 * The one rule for the whole site, like `quorum.ts` is for attendance:
 * public is anybody, members is the people on the thing (and the circle's
 * GM), and `organisers` (the stored name, kept) is the circle's GM alone.
 * Nothing else decides it a second way.
 */
export function canSee(
  visibility: Visibility,
  viewer: Viewer,
  isMember: boolean,
  circleId: string = FIRST_CIRCLE_ID
): boolean {
  // Whoever runs the row's circle sees it all; running another circle is nobody special here.
  if (runsCircle(viewer, circleId)) return true
  switch (visibility) {
    case 'public':
      return true
    case 'members':
      return viewer.userId !== undefined && isMember
    default:
      return false
  }
}

export function isVisibility(value: unknown): value is Visibility {
  return value === 'public' || value === 'members' || value === 'organisers'
}

/** Where somebody is acting: a circle, and the campaign in it when there is one. */
export interface ActScope {
  circleId: string
  /** A campaign's GMs may act on that campaign, and only that one. */
  campaignId?: string
}

/**
 * The one rule for who may act, beside `canSee` for who may look. Kith has two
 * roles, GM and player (Jrvs, Dec 16): a circle is run by its GM, the owner
 * who made it, and a campaign by its GMs as well. No list of organisers and
 * no server role grant anything (their old rows are kept, unread). Nothing
 * else decides it a second way.
 */
export async function canAct(
  env: Env,
  userId: PersonId | undefined,
  scope: ActScope
): Promise<boolean> {
  if (!userId) return false
  const d = db(env)

  const circle = await d
    .select({ ownerUserId: schema.circles.ownerUserId })
    .from(schema.circles)
    .where(eq(schema.circles.id, scope.circleId))
    .get()
  if (circle?.ownerUserId === userId) return true

  if (scope.campaignId) {
    const member = await d
      .select({ role: schema.campaignMembers.role })
      .from(schema.campaignMembers)
      .where(
        and(
          eq(schema.campaignMembers.campaignId, scope.campaignId),
          eq(schema.campaignMembers.userId, userId)
        )
      )
      .get()
    if (member?.role === 'gm') return true
  }
  return false
}

/** Every circle `canAct` lets them run, in one read: the ones they own. For a list, which can't ask circle by circle. */
export async function circlesRunBy(
  env: Env,
  userId: PersonId | undefined
): Promise<ReadonlySet<string>> {
  if (!userId) return new Set()
  const owned = await db(env)
    .select({ id: schema.circles.id })
    .from(schema.circles)
    .where(eq(schema.circles.ownerUserId, userId))
    .all()
  return new Set(owned.map(circle => circle.id))
}

/**
 * Whether anybody at all can run a circle: its GM, the owner. A circle with
 * none is a missing setting rather than a refused person, so the console
 * answers 503 for it.
 */
export async function isAdministered(env: Env, circleId: string): Promise<boolean> {
  const circle = await db(env)
    .select({ ownerUserId: schema.circles.ownerUserId })
    .from(schema.circles)
    .where(eq(schema.circles.id, circleId))
    .get()
  return Boolean(circle?.ownerUserId)
}
