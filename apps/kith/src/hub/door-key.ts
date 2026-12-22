import { HOME_CIRCLE } from '../circles/index.ts'
import { currentPerson } from '../db/users.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'

/**
 * A door request's key: the person, and the circle whose server the door opens
 * on. The first circle's keeps the spelling it had when there was one door, so
 * jobs, posts and buttons made before still find their request. A custom id
 * splits on ":", so the circle rides after a ".".
 */
export function doorKey(userId: PersonId, circleId: string): string {
  return circleId === HOME_CIRCLE ? userId : `${userId}.${circleId}`
}

function fromDoorKey(key: string): { userId: PersonId; circleId: string } {
  const at = key.indexOf('.')
  return at === -1
    ? { userId: key, circleId: HOME_CIRCLE }
    : { userId: key.slice(0, at), circleId: key.slice(at + 1) }
}

/** Whose door a button's key is for, as who they are now. */
export async function atDoor(
  env: Env,
  key: string
): Promise<{ userId: PersonId; circleId: string }> {
  const { userId, circleId } = fromDoorKey(key)
  return { userId: await currentPerson(env, userId), circleId }
}
