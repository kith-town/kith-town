import { and, eq, isNull, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'

/** One visitor's presses this close are one, as presses this close share one alert (`./safety.ts`). */
const SAME_SECONDS = 120
/** A press older than this is from an earlier session. */
const TONIGHT_SECONDS = 12 * 3600
/** How many of a visitor's presses an hour, of all campaigns, send word to Discord and the GM. Any more are quiet. */
const ALERTS_AN_HOUR = 3

/** What a visitor's press comes to: the one already up, or a new one in its place. */
export type VisitorPress = { same: string } | { replaces: string | undefined }

/**
 * Somebody who can see a campaign and isn't in it may press its stop sign, and is
 * never refused: they may be at the table tonight. But anybody at all may be a
 * visitor, so they have one press up at a time and only so many alerts, whatever
 * they send. A press past those still pauses every page.
 */
export async function visitorPress(
  env: Env,
  gameId: string,
  userId: PersonId,
  now: number,
  /** The press's id, where its sender made it: sent again, it is the same press. */
  pressId: string | undefined
): Promise<VisitorPress> {
  const [up, alerts] = await Promise.all([
    visitorUp(env, gameId, userId),
    db(env)
      .select({ spent: alertsSpent(userId, now) })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .get()
  ])
  if (up === undefined) return { replaces: undefined }
  // Out of alerts, tonight's stays up as it is: taking its place would only cost it
  // the word still on its way. One from an earlier session told nobody of this one.
  const stays = alerts?.spent === 1 && (up.quiet || up.createdAt > now - TONIGHT_SECONDS)
  if (stays || up.id === pressId || up.createdAt > now - SAME_SECONDS) return { same: up.id }
  return { replaces: up.id }
}

/**
 * Whether a visitor has had their alerts, as SQL: decided by the insert itself, so
 * presses on many campaigns at once can't all read that they haven't.
 */
export const alertsSpent = (userId: PersonId, now: number) =>
  sql<number>`((SELECT count(*) FROM stop_signs WHERE user_id = ${userId} AND visitor = 1
    AND quiet = 0 AND created_at > ${now - 3600}) >= ${ALERTS_AN_HOUR})`

/** A visitor's one press that is up. */
export const visitorUp = (env: Env, gameId: string, userId: PersonId) =>
  db(env)
    .select({
      id: schema.stopSigns.id,
      createdAt: schema.stopSigns.createdAt,
      quiet: schema.stopSigns.quiet
    })
    .from(schema.stopSigns)
    .where(
      and(
        eq(schema.stopSigns.gameKind, 'campaign'),
        eq(schema.stopSigns.gameId, gameId),
        eq(schema.stopSigns.userId, userId),
        eq(schema.stopSigns.visitor, true),
        isNull(schema.stopSigns.liftedAt)
      )
    )
    .get()
