import type { Env, OutboxMessage } from '../env.ts'
import { publishesTo } from '../projection/staging.ts'
import { loadProjectionTarget } from '../projection/target.ts'
import { tellKithOnce } from './tell-admin.ts'

/**
 * A projection failed its last try and is on its way to the dead-letter queue,
 * which nothing reads. It is always logged, for the error watch. Kith's
 * alerts channel is told only of a Google one: the hourly reconcile asks for a
 * Discord event again, but nothing does the same for every Google change. Once
 * a day, because one cause (a key, an outage) usually fails every session, and
 * without naming the session, which the log does: the calendar is Kith's, not a
 * circle's. Never for a test game, which is not on it.
 *
 * Never throws: the telling can fail for the same reason the projection did,
 * and the rest of the batch still has to be handled.
 */
export async function projectionGivenUp(env: Env, body: OutboxMessage): Promise<void> {
  console.error('projection given up', body)
  if (!body.kind.startsWith('gcal')) return
  try {
    const target = await loadProjectionTarget(env, body.sessionId)
    if (target && !publishesTo(target, 'google')) return
    await tellKithOnce(env, {
      targetId: 'alert:google',
      label: `given-up:${new Date().toISOString().slice(0, 10)}`,
      payload: {
        content: `Kith.town couldn’t update Google Calendar for a session after several tries, so the calendar may be out of date. If others fail today they are only logged: look for "projection given up" in Kith’s errors in Cloudflare.`,
        components: [],
        allowed_mentions: { parse: [], roles: [] }
      }
    })
  } catch (error) {
    console.error('projection alert failed', body, error)
  }
}
