import { HOME_CIRCLE } from '../circles/index.ts'
import type { PersonId } from '../people.ts'
import type { ArmedJob } from './arm.ts'

/** Somebody's place may let them into a circle's Discord server (`inviteToServer`). */
export const INVITE_JOB = 'server-request.invite'

/** The first circle's keeps the spelling it had when there was one server. */
export const serverKey = (userId: PersonId, circleId: string): string =>
  circleId === HOME_CIRCLE ? userId : `${userId}.${circleId}`

/** Invite them to the circle's server, or see that they are in it. */
export const inviteJob = (userId: PersonId, circleId: string): ArmedJob => ({
  id: `${INVITE_JOB}:${serverKey(userId, circleId)}`,
  kind: INVITE_JOB,
  payload: { userId, circleId },
  runAt: Math.floor(Date.now() / 1000)
})
