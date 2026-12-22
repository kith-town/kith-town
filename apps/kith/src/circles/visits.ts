import type { PersonId } from '../people.ts'
import { eq, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { circleOfGuild } from './index.ts'
import { getUser } from '../db/users.ts'
import { whoActs } from '../discord/who-acts.ts'
import type { Interaction } from '../discord/types.ts'

/**
 * Where Kith has seen somebody (`circle_visits`, phase 14). With the bot in
 * many servers, a dashboard can't ask every server whether somebody holds its
 * organiser role; it asks the ones they have been seen in, by a command or a
 * button there. `/console` in a server is how somebody new to it is seen.
 */
const DAY = 86_400

/** Somebody acted in a server: remember its circle, to the day. A server with no circle is nothing. */
export async function noteVisit(
  env: Env,
  userId: PersonId | undefined,
  guildId: string | undefined,
  now: Date
): Promise<void> {
  if (!userId || !guildId) return
  const circle = await circleOfGuild(env, guildId)
  if (!circle) return
  const day = Math.floor(now.getTime() / 1000 / DAY) * DAY
  await db(env)
    .insert(schema.circleVisits)
    .values({ userId, circleId: circle.id, seenAt: day })
    .onConflictDoUpdate({
      target: [schema.circleVisits.userId, schema.circleVisits.circleId],
      set: { seenAt: day },
      setWhere: sql`${schema.circleVisits.seenAt} < ${day}`
    })
}

/** The circles somebody has been seen in. */
export async function visitedCircles(env: Env, userId: PersonId): Promise<Set<string>> {
  const rows = await db(env)
    .select({ circleId: schema.circleVisits.circleId })
    .from(schema.circleVisits)
    .where(eq(schema.circleVisits.userId, userId))
    .all()
  return new Set(rows.map(r => r.circleId))
}

/**
 * Notes the server somebody acted in, by who they are on Kith. Not for anyone Kith
 * keeps no row for: somebody who just deleted their data stays gone, and
 * `/console` keeps whoever runs it first.
 */
export async function noteSeen(env: Env, interaction: Interaction, now: Date): Promise<void> {
  const actor = await whoActs(interaction, env)
  if (actor && (await getUser(env, actor.id)))
    await noteVisit(env, actor.id, interaction.guild_id, now)
}
