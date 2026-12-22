import { and, eq, inArray, sql } from 'drizzle-orm'
import { type db, schema } from '../db/index.ts'

/**
 * Closes any date poll still open to move this session, for the batch that
 * calls it off or moves it by hand: there is nothing left for it to decide, and
 * while one is open nobody is asked about a new "can't make it". Its dates
 * first, as the poll says which they are.
 */
export function closePollsFor(d: ReturnType<typeof db>, sessionId: string) {
  const { datePolls, pollDates } = schema
  const open = and(eq(datePolls.targetSessionId, sessionId), eq(datePolls.status, 'open'))
  return [
    d
      .update(pollDates)
      .set({ outcome: 'lost' })
      .where(inArray(pollDates.pollId, d.select({ id: datePolls.id }).from(datePolls).where(open))),
    d.update(datePolls).set({ status: 'closed', updatedAt: sql`(unixepoch())` }).where(open)
  ] as const
}
