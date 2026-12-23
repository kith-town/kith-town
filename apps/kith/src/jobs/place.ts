import { and, eq, gte, sql } from 'drizzle-orm'
import { type Db, schema } from '../db/index.ts'
import type { PersonId } from '../people.ts'
import { AGAIN, type ArmedJob } from './arm.ts'

/**
 * Somebody's place at a campaign changed, and what hangs off it is still to
 * follow (`settlePlace`): a job, so whatever changed it waits on no game site.
 */
export const PLACE_JOB = 'campaign.place'

/**
 * `gaveUp` when they had a seat and lost it, so only queueing or being Interested
 * since does not keep it for them on a game site; `counted` for any other change:
 * their place counts, or may.
 */
export type PlaceChange = 'counted' | 'gaveUp'

/**
 * What a place job is for: a change to the place, or `linked` when that stands and only
 * the campaign's game site is new, so nothing but their seat there is to follow.
 */
export type PlaceNews = PlaceChange | 'linked'

const placeJobId = (userId: PersonId, campaignId: string, change: PlaceChange) =>
  `${PLACE_JOB}:${change}:${userId}:${campaignId}`

/**
 * One for each person, campaign and change: armed again while it runs, it runs
 * again (`hold`). The change is in the id, since a job keeps its payload.
 */
export function placeJob(userId: PersonId, campaignId: string, change: PlaceChange): ArmedJob {
  return {
    id: placeJobId(userId, campaignId, change),
    kind: PLACE_JOB,
    payload: { userId, campaignId, change },
    runAt: Math.floor(Date.now() / 1000)
  }
}

/**
 * {@link placeJob} as `counted` for whoever took their place at a forming campaign just
 * now, for the batch that moves somebody up from its waitlist without saying whom. One
 * more signed up in the same moments is asked for again, which changes nothing.
 */
export function placeJobsOf(d: Db, campaignId: string) {
  const { jobs, signups } = schema
  const id = sql<string>`${`${PLACE_JOB}:counted:`} || ${signups.userId} || ${`:${campaignId}`}`
  const none = sql<null>`NULL`
  return d
    .insert(jobs)
    .select(
      d
        .select({
          id: id.as('id'),
          kind: sql<string>`${PLACE_JOB}`.as('kind'),
          payload:
            sql`json_object('userId', ${signups.userId}, 'campaignId', ${campaignId}, 'change', 'counted')`.as(
              'payload'
            ),
          idempotencyKey: id.as('idempotency_key'),
          runAt: sql<number>`unixepoch()`.as('run_at'),
          state: sql<'pending'>`'pending'`.as('state'),
          attempts: sql<number>`0`.as('attempts'),
          claimedUntil: none.as('claimed_until'),
          lastError: none.as('last_error'),
          createdAt: sql<number>`unixepoch()`.as('created_at')
        })
        .from(signups)
        .where(
          and(
            eq(signups.targetType, 'campaign_forming'),
            eq(signups.targetId, campaignId),
            eq(signups.state, 'in'),
            gte(signups.updatedAt, sql`unixepoch() - 5`)
          )
        )
    )
    .onConflictDoUpdate({ target: jobs.id, set: AGAIN })
}
