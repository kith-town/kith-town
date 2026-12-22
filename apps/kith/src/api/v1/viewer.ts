import type { PersonId } from '../../people.ts'
import type { Env } from '../../env.ts'
import type { Viewer } from '../../hub/visibility.ts'
import { organiserSeenIn } from '../../hub/organiser-seen.ts'
import { HOME_CIRCLE } from '../../circles/index.ts'
import { visitedCircles } from '../../circles/visits.ts'
import { tiedCircleIds } from './me.ts'
import { canAct } from '../../hub/visibility.ts'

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
 * GM of, the ones they own; every other circle they don't run.
 */
export async function siteViewer(env: Env, userId: PersonId | undefined): Promise<Viewer> {
  const home = await viewerIn(env, userId, HOME_CIRCLE)
  if (!userId) return home
  const candidates = new Set([
    ...(await tiedCircleIds(env, userId)),
    ...(await visitedCircles(env, userId))
  ])
  candidates.delete(HOME_CIRCLE)
  const runs = new Set<string>(home.runs)
  for (const circleId of candidates) {
    if (await organiserSeenIn(env, userId, circleId)) runs.add(circleId)
  }
  return { ...home, runs }
}
