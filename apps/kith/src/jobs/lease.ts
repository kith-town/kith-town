import { and, eq, lte, or } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { jobFailed } from '../obs/job-alert.ts'
import { NotYet } from './not-yet.ts'

const CLAIM_SECONDS = 60

/**
 * A job a drain is allowed to take: one nobody holds, or one whose lease has
 * run out.
 *
 * The second half is what makes `claimed_until` mean anything. It was written
 * and never read, so a job whose isolate died mid-run — a cron invocation
 * evicted, a CPU limit — stayed `claimed` for ever and no later drain would look
 * at it again. The lease was a lease nobody collected.
 *
 * Phase 5 is what makes that bite. A `game-day.lock` job that dies leaves the
 * day in SEATING through its own evening, and a `game-day.post-signup` job that
 * dies leaves a SEATING day with no post anybody can claim a seat on.
 *
 * The same expression guards the claim's `where`, and that is what keeps
 * exactly-once per lease: the drain that wins sets `claimed_until` forward, so a
 * concurrent drain's compare-and-set matches nothing.
 */
export function reclaimable(now: number) {
  return or(
    eq(schema.jobs.state, 'pending'),
    and(eq(schema.jobs.state, 'claimed'), lte(schema.jobs.claimedUntil, now))
  )
}

/** Take a job for one run, or nothing when another drain got there first. */
export async function hold(env: Env, job: typeof schema.jobs.$inferSelect, now: number) {
  const d = db(env)
  const claimed = await d
    .update(schema.jobs)
    .set({ state: 'claimed', claimedUntil: now + CLAIM_SECONDS, attempts: job.attempts + 1 })
    .where(and(eq(schema.jobs.id, job.id), reclaimable(now)))
    .returning({ id: schema.jobs.id })
  if (claimed.length === 0) return undefined
  // The job as this run took it. One re-armed (or called off) while it ran is
  // somebody else's now, and what became of this run must not be written over it.
  const held = and(
    eq(schema.jobs.id, job.id),
    eq(schema.jobs.state, 'claimed'),
    eq(schema.jobs.attempts, job.attempts + 1),
    eq(schema.jobs.claimedUntil, now + CLAIM_SECONDS)
  )
  const back = (to: { attempts?: number; lastError: string | null; runAt: number }) =>
    d
      .update(schema.jobs)
      .set({ state: 'pending', ...to })
      .where(held)

  return {
    done: () => d.update(schema.jobs).set({ state: 'done', lastError: null }).where(held),
    /** It threw: tried again later, and told of when that keeps happening. */
    async stopped(error: unknown): Promise<void> {
      if (error instanceof NotYet) {
        await back({ attempts: job.attempts, lastError: null, runAt: now + error.seconds })
        return
      }
      await back({ lastError: String(error), runAt: now + 60 * job.attempts })
      await jobFailed(env, job, error)
    }
  }
}
