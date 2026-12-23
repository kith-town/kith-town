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

/** What a table still has to hear about the regular day its GM moved (`src/campaigns/regular-move.ts`). */
export const REGULAR_MOVED_JOB = 'campaign.regular-moved'

/** One session of it: when the table last heard it was, and when it is now. */
export interface RegularMove {
  sessionId: string
  was: number
  startsAt: number
  /** Somebody was out, and has to say so again. */
  cleared: boolean
  /** Told it was off, and not yet that it's on again. */
  back?: boolean
  /** One before it may or may not have gone out. */
  unsure?: boolean
  /** Its hours or place may be news too. */
  whole?: boolean
  /** When those on email last heard it was, where that is another day. */
  mailWas?: number
  /** Said already in Discord, or by email (or its email waits, which says it). */
  posted?: boolean
  mailed?: boolean
}

/** That news of a campaign, still to go out. */
export const regularNews = (campaignId: string, states: ('pending' | 'claimed')[] = ['pending']) =>
  and(
    eq(schema.jobs.kind, REGULAR_MOVED_JOB),
    sql`instr(${schema.jobs.id}, ${`${REGULAR_MOVED_JOB}:${campaignId}:`}) = 1`,
    inArray(schema.jobs.state, states)
  )

/** What it still had to say, session by session. */
export async function regularMovesOwed(
  d: ReturnType<typeof db>,
  campaignId: string,
  states: ('pending' | 'claimed')[] = ['pending', 'claimed']
): Promise<Map<string, RegularMove>> {
  const jobs = await d
    .select({
      payload: schema.jobs.payload,
      attempts: schema.jobs.attempts,
      state: schema.jobs.state
    })
    .from(schema.jobs)
    .where(regularNews(campaignId, states))
    .orderBy(asc(schema.jobs.createdAt))
    .all()
  const owedMoves = new Map<string, RegularMove>()
  for (const { payload, attempts, state } of jobs) {
    const { moves, mailed } = payload as unknown as { moves: RegularMove[]; mailed?: number }
    for (const one of moves) {
      const move = mailed ? { ...one, mailed: true } : one
      // The newest: one that took an earlier one's place has what that still had to say.
      // Its email goes before its post: tried once, or being sent this moment, some may have it.
      owedMoves.set(
        move.sessionId,
        attempts > 0 || state === 'claimed' ? { ...move, unsure: true } : move
      )
    }
  }
  return owedMoves
}

/** That for one session, where its regular day went and Discord hasn't said. Moved again since, it isn't that. */
export const regularMoveOwed = async (
  d: ReturnType<typeof db>,
  campaignId: string | null | undefined,
  { id, startsAt }: { id: string; startsAt: number }
): Promise<RegularMove | undefined> => {
  const move = campaignId ? (await regularMovesOwed(d, campaignId)).get(id) : undefined
  return move?.startsAt === startsAt && !move.posted ? move : undefined
}
