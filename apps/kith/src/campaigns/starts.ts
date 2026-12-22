import { and, desc, eq, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import { instantOf, sameClock, wallClockOf } from './recurrence.ts'

/** A campaign's regular start, on the clock of the zone it was kept in. */
export interface Start {
  anchor: number
  zone: string
}

/** Whether something starts at that hour and minute by that zone's clock, or as soon after as a night whose clocks skip it allows. */
export function startsLike({ anchor, zone }: Start, startsAt: number): boolean {
  if (sameClock(anchor, startsAt, zone)) return true
  const { hour, minute, second } = wallClockOf(anchor, zone)
  return instantOf({ ...wallClockOf(startsAt, zone), hour, minute, second }, zone) === startsAt
}

/** What an edit that changed a campaign's zone says of it, in its audit row. */
export interface Rezoned {
  /** The zone it was in. */
  from: string
  /** Whether it still starts when it did, going by its next evening. */
  sameStart: boolean
}

/**
 * The start a campaign has now, as every zone it had it in would put it. A
 * session made before its zone changed keeps its time, which past a clock
 * change only one of the two zones made reads an hour or two off by the new
 * one: by the zone it was made in, it is still a regular one. Goes back as far
 * as the last time its GM chose another start.
 */
export async function startsOf(env: Env, campaignId: string, now: Start): Promise<Start[]> {
  const { auditLog } = schema
  const edits = await db(env)
    .select({ detail: auditLog.detail })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.targetType, 'campaign'),
        eq(auditLog.targetId, campaignId),
        eq(auditLog.action, 'campaign.update'),
        sql`json_type(${auditLog.detail}, '$.after.recurrenceAnchor') IS NOT NULL`
      )
    )
    .orderBy(desc(auditLog.createdAt), sql`rowid DESC`)
    .limit(50)
    .all()
  const starts = [now]
  let zone = now.zone
  for (const { detail } of edits) {
    const { before, after, rezoned } = detail as {
      before: { recurrenceAnchor: number | null }
      after: { recurrenceAnchor: number | null }
      rezoned?: Rezoned
    }
    if (before.recurrenceAnchor === null || after.recurrenceAnchor === null) break
    const was = { anchor: before.recurrenceAnchor, zone: rezoned?.from ?? zone }
    if (!(rezoned?.sameStart ?? startsLike(was, after.recurrenceAnchor))) break
    if (rezoned) starts.push(was)
    zone = was.zone
  }
  return starts
}
