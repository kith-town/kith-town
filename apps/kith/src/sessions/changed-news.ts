import { and, asc, eq, gt, inArray, ne, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'

/** What a table still has to hear about a session its GM changed (`change.ts`), in its notice's job. */
export const CHANGED_NOTICE_JOB = 'session.changed-notice'

/** How a session stood when the table last heard of it. */
export interface Was {
  startsAt: number
  endsAt: number
  location: string | null
  /** The voice channel it meets in, where it has one of its own: two can share a name. */
  channel: string | null
}

/** The voice channel a session meets in, if one of its own. Given a place in words, it keeps the id it had. */
export const ownChannel = (session: {
  locationType: string | null
  discordVoiceChannelId: string | null
}): string | null => (session.locationType === 'voice' ? session.discordVoiceChannelId : null)

/** What its notice has to say. */
export interface News {
  startsAt: number
  was: Was
  /** One before it may or may not have gone out. */
  unsure: boolean
  /** Somebody was out, and has to say so again. */
  cleared: boolean
  /** Told it was off, and not yet that it's on again. */
  back: boolean
}

/** Its changes' notices, whatever became of them. */
const ofSession = (sessionId: string) =>
  and(
    eq(schema.jobs.kind, CHANGED_NOTICE_JOB),
    // Not LIKE: D1 refuses a pattern as long as a session's id can be.
    sql`instr(${schema.jobs.id}, ${`${CHANGED_NOTICE_JOB}:${sessionId}:`}) = 1`
  )

/** Its "it has changed" notices that haven't gone out. */
export const owed = (sessionId: string, states: ('pending' | 'claimed')[] = ['pending']) =>
  and(ofSession(sessionId), inArray(schema.jobs.state, states))

/** What the changes before this one still had to say. */
export async function owedSince(
  d: ReturnType<typeof db>,
  sessionId: string
): Promise<News | undefined> {
  const jobs = await d
    .select({
      payload: schema.jobs.payload,
      state: schema.jobs.state,
      attempts: schema.jobs.attempts
    })
    .from(schema.jobs)
    .where(owed(sessionId, ['pending', 'claimed']))
    .orderBy(asc(schema.jobs.createdAt))
    .all()
  const all = jobs.map(job => ({ ...job, news: job.payload as unknown as News }))
  const [first] = all
  if (!first) return undefined
  return {
    ...first.news,
    // Being sent this moment, or tried before, it may have been heard and may not.
    unsure: all.some(job => job.news.unsure || job.state === 'claimed' || job.attempts > 0),
    cleared: all.some(job => job.news.cleared),
    back: all.some(job => job.news.back)
  }
}

/** Whether another change came after the one this job is for. */
export async function newerThan(env: Env, sessionId: string, jobId: string): Promise<boolean> {
  const { jobs } = schema
  const newer = await db(env)
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        ofSession(sessionId),
        ne(jobs.state, 'cancelled'),
        gt(sql`rowid`, sql`(SELECT rowid FROM ${jobs} WHERE id = ${jobId})`)
      )
    )
    .get()
  return newer !== undefined
}
