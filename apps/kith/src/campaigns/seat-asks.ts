import { and, eq, ne, sql } from 'drizzle-orm'
import { type Db, db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import type { Site } from '../sites.ts'
import { lastPutOn } from './seat-record.ts'

/**
 * What Kith keeps to tell the game sites about somebody's place at a campaign:
 * when they last asked for it (`seat_asks`), and which sites seat them because
 * Kith does (`site_seats`). Written down as it happens, never worked out from
 * the jobs that tell the sites, which move.
 */

const { seatAsks, siteSeats } = schema

/** They ask for a place there now, or whoever runs it puts them there: for the batch that does it. */
export const asksForSeat = (d: Db, campaignId: string, userId: PersonId) =>
  d
    .insert(seatAsks)
    .values({ campaignId, userId, askedAt: sql`(unixepoch())` })
    .onConflictDoUpdate({
      target: [seatAsks.campaignId, seatAsks.userId],
      set: { askedAt: sql`excluded.asked_at` }
    })

/** When they last did, in Unix seconds. */
export async function askedAt(
  env: Env,
  campaignId: string,
  userId: PersonId
): Promise<number | undefined> {
  const row = await db(env)
    .select({ at: seatAsks.askedAt })
    .from(seatAsks)
    .where(and(eq(seatAsks.campaignId, campaignId), eq(seatAsks.userId, userId)))
    .get()
  return row?.at
}

/**
 * When they last took the place they have at a table, in Unix seconds: asked for it, were put on it, or first signed up. 0 with
 * none there. One known gap: a place a site seats without an invite, over an older signup, is
 * as old as that signup, since nothing records it (`joinForming`).
 */
export async function placedAt(env: Env, campaignId: string, userId: PersonId): Promise<number> {
  const { campaignMembers, signups } = schema
  const [seat, asked, put, signup] = await Promise.all([
    db(env)
      .select({ role: campaignMembers.role })
      .from(campaignMembers)
      .where(and(eq(campaignMembers.campaignId, campaignId), eq(campaignMembers.userId, userId)))
      .get(),
    askedAt(env, campaignId, userId),
    lastPutOn(env, campaignId, userId),
    db(env)
      // Interest keeps its old row and records no ask: when it was last marked, then.
      .select({
        at: sql<number>`CASE ${signups.state} WHEN 'interested' THEN ${signups.updatedAt} ELSE ${signups.createdAt} END`
      })
      .from(signups)
      .where(
        and(
          eq(signups.targetType, 'campaign_forming'),
          eq(signups.targetId, campaignId),
          eq(signups.userId, userId),
          ne(signups.state, 'out')
        )
      )
      .get()
  ])
  if (!seat && !signup) return 0
  return Math.max(asked ?? 0, put, signup?.at ?? 0)
}

const theirs = (campaignId: string, userId: PersonId, site?: Site) =>
  and(
    eq(siteSeats.campaignId, campaignId),
    eq(siteSeats.userId, userId),
    site && eq(siteSeats.site, site)
  )

/** A site is about to be asked to seat them: noted first, since its answer may be lost. */
export async function siteSeatsThem(
  env: Env,
  campaignId: string,
  userId: PersonId,
  site: Site
): Promise<void> {
  // Not for a campaign deleted meanwhile: the next of that name may take its id.
  await env.DB.prepare(
    `INSERT OR IGNORE INTO site_seats (campaign_id, user_id, site)
     SELECT id, ?2, ?3 FROM campaigns WHERE id = ?1`
  )
    .bind(campaignId, userId, site)
    .run()
}

/**
 * A site has said it does not seat them: asked to take them off or to have them, or as
 * they left there. Finding them unseated is not that, with a seat perhaps on its way.
 */
export async function siteSeatsThemNot(
  env: Env,
  campaignId: string,
  userId: PersonId,
  site: Site
): Promise<void> {
  await db(env)
    .delete(siteSeats)
    .where(theirs(campaignId, userId, site))
}

/** Whether a site, or any of them, may seat them because Kith does. */
export async function seatedOnSites(
  env: Env,
  campaignId: string,
  userId: PersonId,
  site?: Site
): Promise<boolean> {
  const row = await db(env)
    .select({ site: siteSeats.site })
    .from(siteSeats)
    .where(theirs(campaignId, userId, site))
    .get()
  return row !== undefined
}
