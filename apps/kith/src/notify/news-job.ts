import { sql } from 'drizzle-orm'
import { type Db, db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import { AGAIN } from '../jobs/arm.ts'

/**
 * The rest of a campaign's news, sent by `emailNews`. A job each, armed beside
 * the post that says the same: neither waits on the other, and what a passing
 * failure stopped is tried again.
 */
export const NEWS_JOB = 'campaign.news-email'
export type News =
  | { what: 'on-hold'; sessionId: string }
  /** `label` is its own for each time it is called off (`cancelledNoticeRef`). */
  | {
      what: 'called-off'
      sessionId: string
      label: string
      /** The last start they heard of, where it was moved since and not told. */
      told?: number
    }
  | { what: 'poll'; pollId: string }
  /** Somebody asks to join, for whoever answers; and the answer, for them (`join-news.ts`). */
  | { what: 'ask'; askId: string }
  | { what: 'place'; askId: string; place: 'in' | 'waitlisted' | 'declined' | 'left-out' }
  /** On after all: played without somebody, or put back on. `at` is when it was decided, of the date it had. */
  | {
      what: 'goes-ahead' | 'back-on'
      sessionId: string
      startsAt: number
      at: number
      /** A move they have still to hear of took somebody's "out" with it. */
      cleared?: boolean
    }
  /** `move` is new each time; `told`, that some may have been sent an earlier one (`owesEmail`). */
  | {
      what: 'moved'
      sessionId: string
      from: number
      move: string
      told?: number
      /** A new date is among what changed since they last heard. */
      dated?: number
      /** The rest of how it stood when they last heard. */
      was?: { endsAt: number; location: string | null; channel: string | null } | null
      /** Somebody's "out" went with the date it was about. */
      cleared?: number
    }

export const newsJobId = (what: News['what'], about: string) => `${NEWS_JOB}:${what}:${about}`

const aboutOf = (news: News) =>
  'pollId' in news
    ? news.pollId
    : // Each answer its own: a second press never takes the first one's place.
      news.what === 'place'
      ? `${news.askId}:${news.place}`
      : 'askId' in news
        ? news.askId
        : news.sessionId

const newsJob = (news: News) => ({
  id: newsJobId(news.what, aboutOf(news)),
  kind: NEWS_JOB,
  payload: { ...news },
  runAt: Math.floor(Date.now() / 1000)
})

/** For the batch that makes it news. The newest word of its kind takes the place of one still to go. */
export function newsStatement(d: Db, news: News, onlyNew = false) {
  const { jobs } = schema
  const job = newsJob(news)
  return d
    .insert(jobs)
    .values({ ...job, idempotencyKey: job.id })
    .onConflictDoUpdate({
      target: jobs.id,
      set: { ...AGAIN, payload: sql`excluded.payload` },
      ...(onlyNew ? { setWhere: sql`${jobs.payload} <> excluded.payload` } : {})
    })
}

/**
 * `retried`: its post is being tried again, which must not give the emails of the
 * same news their tries back. An earlier call-off's are another matter.
 */
export async function armNews(env: Env, news: News, retried = false): Promise<void> {
  if (env.EMAIL) await newsStatement(db(env), news, retried)
}
