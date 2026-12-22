import { and, desc, eq, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'

/** What the changes of its regular day that took sessions along did, by the record of them. */
export interface DaysMoved {
  /** Where the last of them that moved it put each session. */
  to: Map<string, number>
  /** Its place in the trail, or 0: what was said about a day before that was about an old one. */
  last: number
  /** Where that one has the weeks of those that stayed behind, by number (`NewSlot.kept`). */
  kept: Map<number, number>
}

export async function daysMoved(env: Env, campaignId: string): Promise<DaysMoved> {
  const { auditLog } = schema
  const rows = await db(env)
    .select({
      row: sql<number>`${auditLog}.rowid`,
      moved: sql<string>`json_extract(${auditLog.detail}, '$.moved')`,
      kept: sql<string | null>`json_extract(${auditLog.detail}, '$.kept')`
    })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.targetType, 'campaign'),
        eq(auditLog.targetId, campaignId),
        eq(auditLog.action, 'campaign.update'),
        sql`json_extract(${auditLog.detail}, '$.moved') IS NOT NULL`
      )
    )
    .orderBy(desc(sql`${auditLog}.rowid`))
    .all()
  const to = new Map<string, number>()
  for (const { moved } of rows)
    for (const one of JSON.parse(moved) as { sessionId: string; to: number }[])
      if (!to.has(one.sessionId)) to.set(one.sessionId, one.to)
  const kept = JSON.parse(rows[0]?.kept ?? '[]') as { number: number; startsAt: number }[]
  return {
    to,
    last: rows[0]?.row ?? 0,
    kept: new Map(kept.map(one => [one.number, one.startsAt]))
  }
}
