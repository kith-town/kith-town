import { and, eq, gte, sql } from 'drizzle-orm'
import { type Db, schema } from '../db/index.ts'
import type { PersonId } from '../people.ts'
import { AGAIN, type ArmedJob } from './arm.ts'

/**
 * Somebody's place at a campaign changed, and what hangs off it is still to
 * follow (`settlePlace`): a job, so whatever changed it waits on none of that.
 */
export const PLACE_JOB = 'campaign.place'

/** One for each person and campaign: armed again while it runs, it runs again (`hold`). */
export function placeJob(userId: PersonId, campaignId: string): ArmedJob {
  return {
    id: `${PLACE_JOB}:${userId}:${campaignId}`,
    kind: PLACE_JOB,
    payload: { userId, campaignId },
    runAt: Math.floor(Date.now() / 1000)
  }
}

/**
 * {@link placeJob} for whoever took their place at a forming campaign just
 * now, for the batch that moves somebody up from its waitlist without saying whom. One
 * more signed up in the same moments is asked for again, which changes nothing.
 */
export function placeJobsOf(d: Db, campaignId: string) {
  const { jobs, signups } = schema
  const id = sql<string>`${`${PLACE_JOB}:`} || ${signups.userId} || ${`:${campaignId}`}`
  const none = sql<null>`NULL`
  return d
    .insert(jobs)
    .select(
      d
        .select({
          id: id.as('id'),
          kind: sql<string>`${PLACE_JOB}`.as('kind'),
          payload: sql`json_object('userId', ${signups.userId}, 'campaignId', ${campaignId})`.as(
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
