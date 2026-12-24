import type { PersonId } from '../../people.ts'
import type { Env } from '../../env.ts'
import type { Viewer } from '../../hub/visibility.ts'
import { organiserSeenIn } from '../../hub/organiser-seen.ts'
import { HOME_CIRCLE } from '../../circles/index.ts'
import { canAct, circlesRunBy } from '../../hub/visibility.ts'

/**
 * The viewer as one circle sees them: who they are, and whether they run that
 * circle as its GM (the site's answer, `organiserSeenIn`). Asked per circle,
 * so the GM of one circle is nobody special in another.
 */
export async function viewerIn(
  env: Env,
  userId: PersonId | undefined,
  circleId: string
): Promise<Viewer> {
  if (!userId) return { userId: undefined, organiser: false, runs: new Set() }
  const organiser = await organiserSeenIn(env, userId, circleId)
  return { userId, organiser, runs: new Set(organiser ? [circleId] : []) }
}

/** The same, for a write: whether they run the circle is asked afresh; a failure is "no". */
export async function freshViewerIn(
  env: Env,
  userId: PersonId | undefined,
  circleId: string
): Promise<Viewer> {
  if (!userId) return { userId: undefined, organiser: false, runs: new Set() }
  try {
    const organiser = await canAct(env, userId, { circleId })
    return { userId, organiser, runs: new Set(organiser ? [circleId] : []) }
  } catch (error) {
    console.warn('GM check failed for a /v1 write', circleId, error)
    return { userId, organiser: false, runs: new Set() }
  }
}

/**
 * The viewer as the site's hub sees them (phase 14): every circle's tables
 * are on it, so whether they run a row's circle is asked of that row's circle
 * (`canSee(..., circleId)`, `runsCircle`). They run the circles they are the
 * GM of, the ones they own; every other circle they don't run. A failure is
 * "none", as in `organiserSeenIn`.
 */
export async function siteViewer(env: Env, userId: PersonId | undefined): Promise<Viewer> {
  const runs = await circlesRunBy(env, userId).catch((error: unknown) => {
    console.warn('GM check failed on the site', error)
    return new Set<string>()
  })
  return { userId, organiser: runs.has(HOME_CIRCLE), runs }
}
