import type { Env, OutboxMessage } from '../env.ts'
import { projectDiscordEvent, unprojectOrphanedEvent } from '../discord/events.ts'
import { asDiscordFailure } from '../discord/rest.ts'
import { isProjectable, loadProjectionTarget, type ProjectionTarget } from '../projection/target.ts'
import { takesEvent } from '../campaigns/event-cap.ts'

/** `MAX_RETRIES` in cloudflare.config.ts: the first try and this many more. */
export const MAX_RETRIES = 5

/** The longest a queue holds a message back: 24 hours. */
const MAX_DELAY_SECONDS = 86_400

/**
 * Outbound projection. Discord *scheduled events* only, which Kith reconciles
 * against a stored fingerprint. Messages never appear here: they are sent once
 * and forgotten.
 *
 * Load the session from D1 (the
 * message carries only an id), decide whether it should be projected at all,
 * hand it to the projector, and let a throw become a retry. After the
 * configured retries the message is dropped: the last try is logged for the
 * error watch, and the hourly reconcile asks for the event again.
 *
 * A rate limit is Discord's pace, not a failure: the message goes again once
 * the wait Discord named is over, and nothing is logged as an error unless it
 * runs out of tries.
 */
export async function handleQueueBatch(
  batch: MessageBatch<OutboxMessage>,
  env: Env,
  _ctx: ExecutionContext
): Promise<void> {
  for (const message of batch.messages) {
    try {
      await project(message.body, env)
      message.ack()
    } catch (error) {
      const waitMs = asDiscordFailure(error)?.retryAfterMs
      if (waitMs === undefined) {
        console.error('projection failed', message.body, error)
        message.retry()
      } else {
        const delaySeconds = Math.min(Math.ceil(waitMs / 1000) + 1, MAX_DELAY_SECONDS)
        console.info('projection waits for Discord', message.body, delaySeconds)
        message.retry({ delaySeconds })
      }
      if (message.attempts > MAX_RETRIES) console.error('projection given up', message.body)
    }
  }
}

/**
 * Exported so it can be tested without a queue, and called with the same
 * message shape a redelivery would carry: projecting twice must be indistinct
 * from projecting once.
 */
export async function project(body: OutboxMessage, env: Env): Promise<void> {
  // A `gcal.*` message from before the Google Calendar sync was removed: nothing to do.
  if (!body.kind.startsWith('discord.')) return
  const target = await loadProjectionTarget(env, body.sessionId, { evenOff: true })

  // `isProjectable` guards what Kith *publishes*. A delete is the opposite —
  // it is how something published comes down — so gating it on the campaign
  // still running would strand a concluded campaign's events out there forever,
  // with an ack saying the work was done.
  const retracting = body.kind === 'discord.event.delete'

  if (!target) {
    // The session row is gone. For an upsert that is the end of it: there is
    // nothing to project, and a retry can never succeed.
    //
    // For a *delete* it is the opposite. Deleting is precisely when the row
    // disappears, so a missing session is this path's common case, and returning
    // here used to ack a retraction that had quietly done nothing — leaving the
    // event up with nobody holding its id. The ledger does not cascade, so it
    // still knows what to take down.
    if (!retracting) return
    return unprojectOrphanedEvent(env, body.sessionId)
  }

  // Asked for while the campaign rested, and it is running again: this delete is
  // late, and what it would take down is wanted.
  if (retracting) {
    const verdict = await lateDelete(env, target)
    if (verdict === 'leave') return
    if (verdict === 'upsert') return project({ ...body, kind: 'discord.event.upsert' }, env)
  }

  if (!retracting && !isProjectable(target)) return
  // Its campaign was hidden and shows again: this take-down, late or retried, is void.
  if ('hidden' in body && isProjectable(target) && target.session.state !== 'CANCELLED') return
  await projectDiscordEvent(env, target, body.kind)

  // Put back on while its take-down was under way: whatever that took down is wanted.
  if (target.session.state !== 'CANCELLED') return
  const since = await loadProjectionTarget(env, body.sessionId)
  if (since && since.session.state !== 'CANCELLED') return project(body, env)
}

/**
 * What a delete should do by the time it is handled. A session that is on, in a
 * running campaign, belongs on Discord while it is one of its campaign's next
 * two, so there the delete becomes an upsert. An event whose session has started is left alone, as the hourly reconcile leaves it.
 */
async function lateDelete(
  env: Env,
  target: ProjectionTarget
): Promise<'delete' | 'upsert' | 'leave'> {
  const { session } = target
  if (session.state === 'CANCELLED' || !isProjectable(target)) return 'delete'
  const now = new Date()
  if (session.startsAt <= Math.floor(now.getTime() / 1000)) return 'leave'
  return (await takesEvent(env, session.id, now)) ? 'upsert' : 'delete'
}
