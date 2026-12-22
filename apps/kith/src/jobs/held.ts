import { and, eq } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import { NEWS_JOB, type News } from '../notify/news-job.ts'
import { enqueueHiding } from '../projection/outbox.ts'
import { CANCELLED_NOTICE_JOB } from '../sessions/lifecycle.ts'

/** How long a job of a campaign switched off waits before it is looked at again. */
const HELD_SECONDS = 3600

/** `last_error` of a job held back, which `switchOn` lets go. */
export const HELD = 'held: its campaign is switched off'

interface Ids {
  sessionId?: string
  pollId?: string
  campaignId?: string
  surveyId?: string
  logId?: number
  suggestionId?: string
}

/**
 * Whether a job is about a campaign switched off with its GM's account. It
 * waits, neither run nor lost, until they are back; one about an evening that
 * has started meanwhile is finished with, since a reminder of it could only
 * come late. The register is the exception: it is what marks the evening
 * played. Projecting a hidden campaign's session takes it down. A stop
 * sign's alert is never held, somebody pressed it for a reason, nor the word
 * that an evening was called off before the account was.
 */
export async function heldBack(
  env: Env,
  job: typeof schema.jobs.$inferSelect,
  now: number
): Promise<boolean> {
  if (job.kind === CANCELLED_NOTICE_JOB) return false
  if (job.kind === NEWS_JOB && (job.payload as News).what === 'called-off') return false
  const ids = (job.payload ?? {}) as Ids
  const about = [
    ids.sessionId,
    ids.pollId,
    ids.campaignId,
    ids.surveyId,
    ids.logId,
    ids.suggestionId
  ].map(id => id ?? null)
  if (about.every(id => id === null)) return false
  const row = await env.DB.prepare(
    `SELECT off_at, (SELECT starts_at FROM sessions WHERE id = ?1) AS starts_at
     FROM campaigns WHERE id IN (
       ?3,
       (SELECT campaign_id FROM sessions WHERE id = ?1),
       (SELECT coalesce(p.campaign_id, s.campaign_id) FROM date_polls p
        LEFT JOIN sessions s ON s.id = p.target_session_id WHERE p.id = ?2),
       (SELECT campaign_id FROM surveys WHERE id = ?4),
       (SELECT s.campaign_id FROM session_logs l JOIN sessions s ON s.id = l.session_id
        WHERE l.id = ?5),
       (SELECT game_id FROM suggestions WHERE id = ?6 AND game_kind = 'campaign'))
     ORDER BY off_at IS NULL LIMIT 1`
  )
    .bind(...about)
    .first<{ off_at: number | null; starts_at: number | null }>()
  const off = row?.off_at != null
  // One held before still answers for how late it is, now that its campaign is back.
  if (!row || !(off || job.lastError === HELD)) return false
  const late =
    !ids.pollId &&
    job.kind !== 'attendance.assume' &&
    row.starts_at !== null &&
    row.starts_at <= now
  if (!off && !late) return false
  const takeDown = job.kind === 'session.project' && ids.sessionId
  if (takeDown && !late) await enqueueHiding(env, takeDown)
  await db(env)
    .update(schema.jobs)
    .set(
      late || takeDown
        ? { state: 'done' }
        : {
            state: 'pending',
            runAt: now + HELD_SECONDS,
            attempts: job.attempts,
            lastError: HELD
          }
    )
    // Only as this run took it (`hold`): one let go meanwhile is to run again.
    .where(
      and(
        eq(schema.jobs.id, job.id),
        eq(schema.jobs.state, 'claimed'),
        eq(schema.jobs.attempts, job.attempts + 1)
      )
    )
  return true
}
