import { and, eq, inArray, sql } from 'drizzle-orm'
import { type db, schema } from '../db/index.ts'

/** The two notices that say a session is on: played without somebody, or put back on. */
export const GOES_AHEAD_JOB = 'session.goes-ahead'
export const RESTORED_NOTICE_JOB = 'session.restored-notice'

/** Either of them for this session, still to go out. */
const waiting = (sessionId: string) =>
  and(
    eq(schema.jobs.state, 'pending'),
    inArray(schema.jobs.kind, [GOES_AHEAD_JOB, RESTORED_NOTICE_JOB]),
    // Not LIKE: D1 refuses a pattern as long as a session's id can be.
    sql`instr(${schema.jobs.id}, ${schema.jobs.kind} || ${`:${sessionId}:`}) = 1`
  )

/** Those the table is still owed. */
export const onNoticesWaiting = (d: ReturnType<typeof db>, sessionId: string) =>
  d.select({ kind: schema.jobs.kind }).from(schema.jobs).where(waiting(sessionId))

/** Calls them off, for the newer one that says it instead. */
export const dropOnNotices = (d: ReturnType<typeof db>, sessionId: string) =>
  d
    .update(schema.jobs)
    .set({ state: 'cancelled', claimedUntil: null, lastError: null })
    .where(waiting(sessionId))
