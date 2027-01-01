import { feedbackDesk, feedbackPage } from '@kithtown/worker/feedback'
import type { FeedbackKind, FeedbackRefusal, SweepResult } from '@kithtown/worker/feedback'
import { eq } from 'drizzle-orm'
import { db, schema } from './db/index.ts'
import type { Env } from './env.ts'
import { personFrom } from './hub/people.ts'
import { reminderAddressOf } from './notify/email-reminders.ts'
import { CURRENT_ORIGIN } from './http/legacy-host.ts'
import type { PersonId } from './people.ts'
import { REPORT_MAX } from './report-max.ts'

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
  sources: { site: 'kith.town’s Suggest or report', campaign: 'a campaign’s page on kith.town' }
})

/** The refusal, in Kith's words. */
export const FEEDBACK_REFUSAL: Record<FeedbackRefusal, string> = {
  short: 'Say a little more: ten characters at least.',
  long: 'Keep it under 2,000 characters.',
  limit: 'That’s five today. Try again tomorrow.'
}

export const REPORT_REFUSAL: typeof FEEDBACK_REFUSAL = {
  ...FEEDBACK_REFUSAL,
  long: 'Keep it under 1,500 characters.'
}

/** A name somebody typed, on one line and short enough to leave the note room. */
const named = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, 100)

/**
 * Somebody reports a campaign: to Jrvs alone, through the same desk and its five a day. Unlike a
 * note about the site it says who sent it, so they can be written back to, and the form says so.
 * Nothing happens to the campaign by itself, and its GM isn't told.
 */
export async function reportCampaign(
  env: Env,
  campaign: { id: string; name: string; lead: { name: string } | null },
  sender: PersonId,
  text: string
): Promise<FeedbackRefusal | null> {
  const said = text.trim()
  // Asked of their own words, before the lines above them make any note long enough.
  if (said.length < 10) return 'short'
  if (said.length > REPORT_MAX) return 'long'
  const [user, address] = await Promise.all([
    db(env).select().from(schema.users).where(eq(schema.users.id, sender)).get(),
    reminderAddressOf(env, sender)
  ])
  const from = [
    user ? named(personFrom(user).name) : 'Someone',
    address ?? (user?.username ? `${named(user.username)}, no email` : 'no email')
  ]
  return feedback.accept(env.DB, {
    sender,
    source: 'campaign',
    kind: 'report',
    text: [
      `Campaign “${named(campaign.name)}”`,
      `${CURRENT_ORIGIN}/campaigns/${encodeURIComponent(campaign.id)}`,
      ...(campaign.lead ? [`GM: ${named(campaign.lead.name)}`] : []),
      `From: ${from[0]} (${from[1]})`,
      '',
      said
    ].join('\n'),
    page: null
  })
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
