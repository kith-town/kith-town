import type { Env, OutboxMessage } from '../env.ts'
import { publishesTo } from '../projection/staging.ts'
import { loadProjectionTarget, sessionTitle } from '../projection/target.ts'
import { FIRST_CIRCLE_ID } from '../circles/index.ts'
import { tellAdminOnce } from './tell-admin.ts'

/**
 * A projection failed its last try and is on its way to the dead-letter queue,
 * which nothing reads. It is always logged, for the error watch. The admin is
 * told only of a Google one: the hourly reconcile asks for a Discord event
 * again, but nothing does the same for every Google change. Once a day,
 * because one cause (a key, an outage) usually fails every session, and always
 * the first circle's admin, who runs Kith: the calendar is Kith's, not a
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
    const name = target ? sessionTitle(target) : body.sessionId
    await tellAdminOnce(env, {
      targetId: 'alert:google',
      label: `given-up:${new Date().toISOString().slice(0, 10)}`,
      payload: {
        content: `Kith.town couldn’t update Google Calendar for **${name}** after several tries, so the calendar may be out of date for it. If others fail today they are only logged: look for "projection given up" in Kith’s errors in Cloudflare.`,
        components: [],
        allowed_mentions: { parse: [], roles: [] }
      },
      circleId: FIRST_CIRCLE_ID
    })
  } catch (error) {
    console.error('projection alert failed', body, error)
  }
}
