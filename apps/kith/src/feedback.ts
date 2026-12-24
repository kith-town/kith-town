import { feedbackDesk, feedbackPage } from '@kithtown/worker/feedback'
import type { FeedbackKind, FeedbackRefusal, SweepResult } from '@kithtown/worker/feedback'
import type { Env } from './env.ts'

/**
 * Kith's "Suggest or report" (`/feedback`): a signed-in person's note
 * waits in D1's `feedback` table, then the hourly sweep emails it to
 * feedback@kith.town with no name on it (the kit's desk,
 * `@kithtown/worker/feedback`). Without the EMAIL binding notes wait, a week
 * at most.
 */
export const feedback = feedbackDesk({
  to: 'feedback@kith.town',
  name: 'Kith.town feedback',
  sources: { site: 'kith.town’s Suggest or report' }
})

/** The refusal, in Kith's words. */
export const FEEDBACK_REFUSAL: Record<FeedbackRefusal, string> = {
  short: 'Say a little more: ten characters at least.',
  long: 'Keep it under 2,000 characters.',
  limit: 'That’s five today. Thanks for all of them: try again tomorrow.'
}

export const feedbackKind = (raw: unknown): FeedbackKind =>
  raw === 'report' ? 'report' : 'suggestion'

// A top-level route is a plain word; anything else (an id, %2F) is dropped.
const ROUTE = /^[a-z][a-z-]{0,39}$/

/**
 * The page a note names, kept to what an unnamed note may say: a dashboard or
 * table address can hold an id or an invite, so only its first segment is
 * named (`/tables/`), and never a query.
 */
export function publicPage(raw: unknown): string | null {
  const page = feedbackPage(typeof raw === 'string' ? raw : undefined)
  if (page === null) return null
  const first = page.split(/[?#]/)[0]?.split('/')[1] ?? ''
  return ROUTE.test(first) ? `/${first}/` : '/'
}

/** The hourly sweep (the cron's `feedback` tick). */
export function sweepFeedback(env: Env, now = Date.now()): Promise<SweepResult> {
  return feedback.sweep(env.DB, env.EMAIL, { now, staging: env.ENVIRONMENT === 'staging' })
}
