import type { Env, OutboxMessage } from '../env.ts'
import {
  projectDiscordEvent,
  unprojectOrphanedEvent as unprojectOrphanedDiscordEvent
} from '../discord/events.ts'
import {
  noGoogle,
  projectGoogleEvent,
  unprojectOrphanedEvent as unprojectOrphanedGoogleEvent
} from '../google/calendar.ts'
import { isProjectable, loadProjectionTarget, type ProjectionTarget } from '../projection/target.ts'
import { publishesTo } from '../projection/staging.ts'
import { surfacesFor } from '../campaigns/event-cap.ts'
import type { ProjectionSurface } from '../projection/outbox.ts'
import { projectionGivenUp } from '../obs/projection-alert.ts'

/** `MAX_RETRIES` in cloudflare.config.ts: the first try and this many more. */
export const MAX_RETRIES = 5

/**
 * Outbound projection. Google Calendar and Discord *scheduled events* only —
 * both of which Kith reconciles against a stored fingerprint. Messages never
 * appear here: they are sent once and forgotten.
 *
 * The spine is the same for every projector: load the session from D1 (the
 * message carries only an id), decide whether it should be projected at all,
 * hand it to the projector, and let a throw become a retry. After the
 * configured retries the message lands in the dead-letter queue, which is the
 * record of what could not be projected; nothing reads it, so the last try says
 * so itself (`src/obs/projection-alert.ts`).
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
      console.error('projection failed', message.body, error)
      message.retry()
      if (message.attempts > MAX_RETRIES) await projectionGivenUp(env, message.body)
    }
  }
}

/**
 * Exported so it can be tested without a queue, and called with the same
 * message shape a redelivery would carry: projecting twice must be indistinct
 * from projecting once.
 */
export async function project(body: OutboxMessage, env: Env): Promise<void> {
  // Staging has no Google calendar of its own: nothing is up there, or comes down.
  if (body.kind.startsWith('gcal') && noGoogle(env)) return
  const target = await loadProjectionTarget(env, body.sessionId, { evenOff: true })

  // `isProjectable` guards what Kith *publishes*. A delete is the opposite —
  // it is how something published comes down — so gating it on the campaign
  // still running would strand a concluded campaign's events out there forever,
  // with an ack saying the work was done.
  const retracting = body.kind === 'discord.event.delete' || body.kind === 'gcal.delete'

  if (!target) {
    // The session row is gone. For an upsert that is the end of it: there is
    // nothing to project and nothing to retry, and retrying would only fill the
    // DLQ with work that can never succeed.
    //
    // For a *delete* it is the opposite. Deleting is precisely when the row
    // disappears, so a missing session is this path's common case, and returning
    // here used to ack a retraction that had quietly done nothing — leaving the
    // event up with nobody holding its id. The ledger does not cascade, so it
    // still knows what to take down.
    if (!retracting) return
    return body.kind === 'discord.event.delete'
      ? unprojectOrphanedDiscordEvent(env, body.sessionId)
      : unprojectOrphanedGoogleEvent(env, body.sessionId)
  }

  // Asked for while the campaign rested, and it is running again: this delete is
  // late, and what it would take down is wanted.
  if (retracting) {
    const surface = body.kind === 'gcal.delete' ? 'google' : 'discord'
    const verdict = await lateDelete(env, target, surface)
    if (verdict === 'leave') return
    if (verdict === 'upsert')
      return project(
        { ...body, kind: surface === 'google' ? 'gcal.upsert' : 'discord.event.upsert' },
        env
      )
  }

  if (!retracting && !isProjectable(target)) return
  // Its campaign was hidden and shows again: this take-down, late or retried, is void.
  if ('hidden' in body && isProjectable(target) && target.session.state !== 'CANCELLED') return
  // A test game keeps off the calendar people subscribe to, and off the
  // server's event list (src/projection/staging.ts). Deletes still pass, for
  // the same reason as above.
  if (!retracting && !publishesTo(target, body.kind.startsWith('gcal') ? 'google' : 'discord')) {
    // It met in its voice channel and no longer does: the event it had there comes down.
    if (body.kind === 'discord.event.upsert' && target.session.discordEventId)
      await projectDiscordEvent(env, target, 'discord.event.delete')
    return
  }

  switch (body.kind) {
    case 'discord.event.upsert':
    case 'discord.event.delete':
      await projectDiscordEvent(env, target, body.kind)
      break

    case 'gcal.upsert':
    case 'gcal.delete':
      await projectGoogleEvent(env, target, body.kind)
      break
  }

  // Put back on while its take-down was under way: whatever that took down is wanted.
  if (target.session.state !== 'CANCELLED') return
  const since = await loadProjectionTarget(env, body.sessionId)
  if (since && since.session.state !== 'CANCELLED') return project(body, env)
}

/**
 * What a delete should do by the time it is handled. A session that is on, in a
 * running campaign, belongs on the calendar, and on Discord while it is one of
 * its campaign's next two, so there the delete becomes an upsert. A Discord event
 * whose session has started is left alone, as the hourly reconcile leaves it.
 */
async function lateDelete(
  env: Env,
  target: ProjectionTarget,
  surface: ProjectionSurface
): Promise<'delete' | 'upsert' | 'leave'> {
  const { session } = target
  if (session.state === 'CANCELLED' || !isProjectable(target) || !publishesTo(target, surface))
    return 'delete'
  if (surface === 'google') return 'upsert'
  const now = new Date()
  if (session.startsAt <= Math.floor(now.getTime() / 1000)) return 'leave'
  return (await surfacesFor(env, session.id, now)).includes(surface) ? 'upsert' : 'delete'
}
