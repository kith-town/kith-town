import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { type Db, db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'

/**
 * Who put somebody on a table, or took them off it, as the audit log has it: a
 * leaving stands until they, or whoever runs the table, choose otherwise.
 */

const seatChange = (campaignId: string, userId: PersonId) =>
  and(
    eq(schema.auditLog.targetType, 'campaign'),
    eq(schema.auditLog.targetId, campaignId),
    inArray(schema.auditLog.action, ['member.add', 'member.remove']),
    // Not what was done at a table deleted since, whose name, and so id, this one took.
    sql`${schema.auditLog.createdAt} >= (SELECT created_at FROM campaigns WHERE id = ${campaignId})`,
    sql`json_extract(${schema.auditLog.detail}, '$.userId') = ${userId}`
  )

/** The last thing done to somebody's seat at a table: put on it, or taken off, and by whom. */
export function lastSeatChange(env: Env, campaignId: string, userId: PersonId) {
  return db(env)
    .select({
      action: schema.auditLog.action,
      actor: schema.auditLog.actorUserId,
      at: schema.auditLog.createdAt,
      self: sql<number | null>`json_extract(${schema.auditLog.detail}, '$.self')`,
      via: sql<string | null>`json_extract(${schema.auditLog.detail}, '$.via')`
    })
    .from(schema.auditLog)
    .where(seatChange(campaignId, userId))
    .orderBy(desc(schema.auditLog.createdAt), sql`rowid DESC`)
    .get()
}

/**
 * When they were last put on it, in Unix seconds, by themselves or whoever runs it: not Kith's
 * own doing with a place they had (seated from a signup, or two accounts made one), nor a ghost.
 * Whoever runs it giving somebody signed up their first roster row counts: they say who plays.
 */
export async function lastPutOn(env: Env, campaignId: string, userId: PersonId) {
  const { auditLog } = schema
  const row = await db(env)
    .select({ at: sql<number | null>`max(${auditLog.createdAt})` })
    .from(auditLog)
    .where(
      and(
        seatChange(campaignId, userId),
        eq(auditLog.action, 'member.add'),
        sql`json_extract(${auditLog.detail}, '$.after.fromSignup') IS NULL`,
        sql`json_extract(${auditLog.detail}, '$.after.merged') IS NULL`,
        sql`coalesce(json_extract(${auditLog.detail}, '$.after.ghost'), 0) = 0`
      )
    )
    .get()
  return row?.at ?? 0
}

/** Their own leaving: `self` in its row, since the actor goes with an account that is deleted. */
export const byThemselves = (
  last: { actor: string | null; self: number | null },
  userId: PersonId
) => last.self === 1 || last.actor === userId

/**
 * Whether somebody whoever runs a table took off may not come back by
 * themselves: they are on it again once anybody who runs it seats them.
 */
export async function keptOff(env: Env, campaignId: string, userId: PersonId): Promise<boolean> {
  const last = await lastSeatChange(env, campaignId, userId)
  return last?.action === 'member.remove' && !byThemselves(last, userId)
}

/** {@link takenOff} for somebody without a roster seat, for the batch that gives up their signup. */
export async function comesOff(
  env: Env,
  d: Db,
  campaignId: string,
  userId: PersonId,
  by: { actor: PersonId; via?: string | undefined },
  before: Record<string, unknown>
) {
  // Taken off already, giving up what is left over is no way round that.
  if (by.actor === userId && (await keptOff(env, campaignId, userId))) return []
  return [takenOff(d, campaignId, userId, by, before)]
}

/**
 * The audit row of somebody coming off a table, `self` when by themselves: what
 * keeps them off it until they, or whoever runs it, choose otherwise (`joinAsPlayer`).
 */
export function takenOff(
  d: Db,
  campaignId: string,
  userId: PersonId,
  { actor, via }: { actor: PersonId; via?: string | undefined },
  before: Record<string, unknown>
) {
  return d.insert(schema.auditLog).values({
    id: crypto.randomUUID(),
    actorUserId: actor,
    action: 'member.remove',
    targetType: 'campaign',
    targetId: campaignId,
    detail: {
      userId,
      before,
      ...(via ? { via } : {}),
      ...(actor === userId ? { self: true } : {})
    }
  })
}

/**
 * The row of somebody signed up again after coming off a table, so that no longer
 * stands (a roster seat logs its own): for the batch that signs them up. None for
 * somebody who never came off it.
 */
export async function backOnIt(env: Env, d: Db, campaignId: string, userId: PersonId) {
  if ((await lastSeatChange(env, campaignId, userId))?.action !== 'member.remove') return []
  return [
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: userId,
      action: 'member.add',
      targetType: 'campaign',
      targetId: campaignId,
      detail: { userId, before: null, after: { signup: true } }
    })
  ]
}

/** When they came off a table, in Unix seconds, if that is the last thing on record of their seat. */
export async function lastLeft(
  env: Env,
  campaignId: string,
  userId: PersonId
): Promise<number | undefined> {
  const last = await lastSeatChange(env, campaignId, userId)
  return last?.action === 'member.remove' ? last.at : undefined
}
