import { and, eq, inArray, sql } from 'drizzle-orm'
import { type Db, db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import { AGAIN } from '../jobs/arm.ts'
import type { PersonId } from '../people.ts'
import { regularMovesOwed, type RegularMove } from '../sessions/changed-news.ts'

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
  /** A GM wrote a session up, for the campaign's players. */
  | { what: 'recap'; logId: number }
  /** Somebody asks to join, for whoever answers; and the answer, for them (`join-news.ts`). */
  | { what: 'ask'; askId: string }
  | { what: 'place'; askId: string; place: 'in' | 'waitlisted' | 'declined' | 'left-out' }
  /** Its GM invited them by name, to play again (`src/campaigns/again.ts`). */
  | { what: 'invited'; campaignId: string; userId: PersonId }
  /** On after all: played without somebody, or put back on. `at` is when it was decided, of the date it had. */
  | {
      what: 'goes-ahead' | 'back-on'
      sessionId: string
      startsAt: number
      at: number
      /** A move they have still to hear of took somebody's "out" with it. */
      cleared?: boolean
    }
  /** A new regular day, and the sessions that went with it. `change` is new each time. */
  | { what: 'new-days'; campaignId: string; change: string; moves: RegularMove[] }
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
    : 'logId' in news
      ? String(news.logId)
      : // Each answer its own: a second press never takes the first one's place.
        news.what === 'place'
        ? `${news.askId}:${news.place}`
        : 'askId' in news
          ? news.askId
          : news.what === 'invited'
            ? `${news.campaignId}:${news.userId}`
            : news.what === 'new-days'
              ? news.campaignId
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

/**
 * A new regular day, by email. What the last one's email still had to say goes
 * in this one, counted from the day those people last heard of.
 */
export async function armNewDays(
  env: Env,
  campaignId: string,
  /** The job whose post says the same, which arms this once however often it is tried. */
  job: string,
  moves: RegularMove[]
): Promise<void> {
  if (!env.EMAIL) return
  const d = db(env)
  const { jobs } = schema
  const last = await d
    .select({ payload: jobs.payload, state: jobs.state, attempts: jobs.attempts })
    .from(jobs)
    .where(eq(jobs.id, newsJobId('new-days', campaignId)))
    .get()
  const before = last?.payload as Extract<News, { what: 'new-days' }> | undefined
  const unsent = new Map(
    last && last.state !== 'done' ? before?.moves.map(move => [move.sessionId, move]) : []
  )
  const merged = moves.map(({ mailWas, ...rest }) => {
    const move = { ...rest, was: mailWas ?? rest.was }
    const left = unsent.get(move.sessionId)
    unsent.delete(move.sessionId)
    // Moved some other way since, and told of it, that is no day they still think it is on.
    const prior = left && (left.startsAt === rest.was || left.was === move.was) ? left : undefined
    if (!prior) return move
    // Tried before, some may have had it: back where it was is then news too.
    const tried = (last?.attempts ?? 0) > 0 || last?.state === 'claimed'
    return {
      ...move,
      was: prior.was,
      cleared: move.cleared || prior.cleared,
      unsure: tried || (move.unsure ?? false) || (prior.unsure ?? false),
      whole: (move.whole ?? false) || (prior.whole ?? false)
    }
  })
  const all = [...unsent.values(), ...merged].sort((a, b) => a.startsAt - b.startsAt)
  const change = crypto.randomUUID()
  await d.batch([
    newsStatement(d, { what: 'new-days', campaignId, change, moves: all }),
    d
      .update(jobs)
      .set({ payload: sql`json_set(${jobs.payload}, '$.mailed', 1)` })
      .where(eq(jobs.id, job))
  ])
}

/** Where a session's regular day went, while the email of that hasn't gone. */
export async function newDayUnsent(
  d: Db,
  campaignId: string | null | undefined,
  { id, startsAt }: { id: string; startsAt: number }
): Promise<RegularMove | undefined> {
  if (!campaignId) return undefined
  // Not armed yet, it waits with the post.
  const waiting = (await regularMovesOwed(d, campaignId)).get(id)
  const held = waiting?.startsAt === startsAt && !waiting.mailed ? waiting : undefined
  const { jobs } = schema
  const job = await d
    .select({ payload: jobs.payload, state: jobs.state, attempts: jobs.attempts })
    .from(jobs)
    .where(
      and(
        eq(jobs.id, newsJobId('new-days', campaignId)),
        inArray(jobs.state, ['pending', 'claimed'])
      )
    )
    .get()
  const { moves } = (job?.payload ?? {}) as { moves?: RegularMove[] }
  // An email before that one, not gone either, has the day those people knew.
  const at = held ? (held.mailWas ?? held.was) : startsAt
  const move = moves?.find(one => one.sessionId === id && one.startsAt === at)
  if (!move) return held
  // Tried once, or being sent this moment, some may have it.
  const tried = job !== undefined && (job.attempts > 0 || job.state === 'claimed')
  return {
    ...move,
    startsAt,
    cleared: move.cleared || (held?.cleared ?? false),
    back: (move.back ?? false) || (held?.back ?? false),
    unsure: tried || (move.unsure ?? false) || (held?.unsure ?? false),
    whole: (move.whole ?? false) || (held?.whole ?? false)
  }
}
