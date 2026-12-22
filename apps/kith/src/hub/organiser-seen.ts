import type { PersonId } from '../people.ts'
import type { Env } from '../env.ts'
import { canAct } from './visibility.ts'

/**
 * Whether somebody runs a circle (is its GM), for what a page *shows*, so the
 * site and `/v1` give the same answer. It is `canAct` read fresh: Kith's own
 * rows, nothing remembered. A failure is "no" for that request, which only
 * ever hides an edit button; every write goes through its own gate.
 */
export async function organiserSeenIn(
  env: Env,
  userId: PersonId,
  circleId: string
): Promise<boolean> {
  try {
    return await canAct(env, userId, { circleId })
  } catch (error) {
    console.warn('GM check failed on the site', circleId, error)
    return false
  }
}
