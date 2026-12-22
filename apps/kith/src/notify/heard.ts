import { and, eq, sql } from 'drizzle-orm'
import { attendanceRows } from '../attendance/rows.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import type { ProjectionTarget } from '../projection/target.ts'

/**
 * Who a session's news is for: its roster, and a guest who said they're coming.
 * A poll that moved it cleared what they had said (`carryOver`), so of a move
 * every guest who had answered hears. Not a ghost, nor
 * somebody taken off the roster, unless they have said since that they're
 * coming (of a move: answered since).
 */
export async function heard(
  env: Env,
  { session }: ProjectionTarget,
  moved = false
): Promise<PersonId[]> {
  const rows = (await attendanceRows(env, session.id)).filter(
    row => row.onRoster || moved || row.intent === 'in'
  )
  if (!session.campaignId || rows.every(row => row.onRoster)) return rows.map(row => row.userId)
  const { attendance, auditLog, campaignMembers } = schema
  const ghosts = await db(env)
    .select({ who: campaignMembers.userId })
    .from(campaignMembers)
    .where(and(eq(campaignMembers.campaignId, session.campaignId), eq(campaignMembers.ghost, 1)))
    .all()
  const removed = await db(env)
    .select({ who: sql<string>`json_extract(${auditLog.detail}, '$.userId')` })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.targetType, 'campaign'),
        eq(auditLog.targetId, session.campaignId),
        eq(auditLog.action, 'member.remove'),
        sql`NOT EXISTS (SELECT 1 FROM ${attendance}
          WHERE ${attendance.sessionId} = ${session.id} ${moved ? sql`` : sql`AND ${attendance.intent} = 'in'`}
            AND ${attendance.userId} = json_extract(${auditLog.detail}, '$.userId')
            AND ${attendance.updatedAt} > ${auditLog.createdAt})`
      )
    )
    .all()
  const left = new Set<string>([...ghosts, ...removed].map(row => row.who))
  return rows.filter(row => row.onRoster || !left.has(row.userId)).map(row => row.userId)
}
