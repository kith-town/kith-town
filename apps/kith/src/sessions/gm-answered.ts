import { and, eq, inArray, or, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import { APPLY_JOB } from '../polls/apply-job.ts'
import { RESCHEDULE_JOB } from '../polls/reschedule.ts'

/**
 * What has become of the GM's choice to find another date: its poll is open,
 * the date that poll picked is being moved to, or the job that opens one is
 * waiting to run. Until then the evening stays on hold, but nothing more is
 * asked of anybody. Undefined when there is nothing under way.
 */
export async function gmAnswered(
  env: Env,
  sessionId: string
): Promise<'polling' | 'moving' | 'opening' | undefined> {
  const d = db(env)
  const [poll, jobs] = await Promise.all([
    d
      .select({ id: schema.datePolls.id })
      .from(schema.datePolls)
      .where(
        and(eq(schema.datePolls.targetSessionId, sessionId), eq(schema.datePolls.status, 'open'))
      )
      .get(),
    d
      .select({ kind: schema.jobs.kind })
      .from(schema.jobs)
      .where(
        and(
          inArray(schema.jobs.state, ['pending', 'claimed']),
          or(
            eq(schema.jobs.id, `${RESCHEDULE_JOB}:${sessionId}`),
            and(
              eq(schema.jobs.kind, APPLY_JOB),
              sql`json_extract(${schema.jobs.payload}, '$.sessionId') = ${sessionId}`,
              // Moved already, and only its Discord notice still trying: the new date is
              // asked about like any other. An older job doesn't say where it was.
              sql`coalesce(json_extract(${schema.jobs.payload}, '$.wasStartsAt') = (
                SELECT ${schema.sessions.startsAt} FROM ${schema.sessions}
                WHERE ${schema.sessions.id} = ${sessionId}), 1) = 1`
            )
          )
        )
      )
      .all()
  ])
  if (poll) return 'polling'
  if (jobs.some(job => job.kind === APPLY_JOB)) return 'moving'
  return jobs.length > 0 ? 'opening' : undefined
}
