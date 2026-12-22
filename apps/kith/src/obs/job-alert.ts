import { eq } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { FIRST_CIRCLE_ID, circleOf } from '../circles/index.ts'
import { db, schema } from '../db/index.ts'
import { SETTING_KEYS, getSetting } from '../db/settings.ts'
import { gmOf } from '../campaigns/roster.ts'
import { dmOnce } from '../discord/admin-dm.ts'
import { escapeMarkdown } from '../discord/markdown.ts'
import { channelOf } from '../attendance/thread.ts'
import { refusesChannel } from '../discord/rest.ts'
import { CURRENT_ORIGIN } from '../http/legacy-host.ts'
import { tellAdminOnce, tellKithOnce } from './tell-admin.ts'

/** A hiccup sorts itself out in a try or two; the fourth is about five minutes in. */
const TELL_AFTER = 4

/**
 * A job failed. It is always logged, and retried; one that keeps failing is
 * also said to somebody, once a day at most. When Discord won't have Kith in a
 * campaign's channel that is its GM, by DM, or its circle's admin when the GM
 * can't be DMed. Anything else is Kith's own trouble, and goes to its alerts
 * channel without naming the campaign: the log has the job's id.
 *
 * Never throws: the telling can fail for the same reason the job did, and the
 * rest of the drain still has to run.
 */
export async function jobFailed(
  env: Env,
  job: typeof schema.jobs.$inferSelect,
  error: unknown
): Promise<void> {
  const tries = job.attempts + 1
  console.error('job failed', job.kind, job.id, `try ${tries}`, error)
  if (tries < TELL_AFTER) return
  try {
    const campaign = await campaignOf(env, job.payload)
    const refused = campaign && (await refusedIn(env, campaign, error))
    const circleId = refused ? circleOf(campaign) : FIRST_CIRCLE_ID
    // Whoever is told is told through their circle's server.
    if (!(await getSetting<string>(env, SETTING_KEYS.guildId, circleId))) return
    const label = `job-failed:${new Date().toISOString().slice(0, 10)}`
    if (!refused) {
      await tellKithOnce(env, {
        targetId: 'alert:jobs',
        label,
        payload: words(
          `Kith.town has tried a job (\`${job.kind}\`) ${tries} times and it keeps failing. If others fail today they are only logged: look for "job failed" in Kith’s errors in Cloudflare.`
        )
      })
      return
    }
    const alert = {
      targetId: `alert:channel:${campaign.id}`,
      label,
      circleId,
      payload: words(
        [
          `Kith.town can’t post in the Discord channel of **${escapeMarkdown(campaign.name)}**, so its players are missing a reminder, a notice or a recap. Discord says the channel is gone, or Kith.town isn’t allowed to post there.`,
          `Let Kith.town post there again, or have whoever runs its circle pick another channel on its Settings tab: ${CURRENT_ORIGIN}/tables/${encodeURIComponent(campaign.id)}/campaign`
        ].join('\n')
      )
    }
    const gm = await gmOf(env, campaign.id)
    if (gm && (await dmOnce(env, { to: gm, ...alert })).outcome !== 'closed') return
    await tellAdminOnce(env, alert)
  } catch (failure) {
    console.error('job alert failed', job.id, failure)
  }
}

/**
 * Whether it was a message in the campaign's own channel that Discord refused. A job may post
 * elsewhere too (the approvals channel), which its GM can't fix.
 */
async function refusedIn(
  env: Env,
  campaign: typeof schema.campaigns.$inferSelect,
  error: unknown
): Promise<boolean> {
  if (!refusesChannel(error)) return false
  const channelId = await channelOf(env, { campaign })
  // The path is only in the message: an error from the governor keeps little else.
  return channelId !== undefined && String(error).includes(`/channels/${channelId}/messages `)
}

function words(content: string) {
  return { content, components: [], allowed_mentions: { parse: [], roles: [] } }
}

/** The campaign a job is about, by its own name or the session, the poll or the recap's. */
async function campaignOf(env: Env, payload: unknown) {
  const { campaignId, sessionId, pollId, logId } = (payload ?? {}) as {
    campaignId?: string
    sessionId?: string
    pollId?: string
    logId?: number
  }
  const { campaigns, datePolls, sessionLogs, sessions } = schema
  const about = sessionId
    ? db(env)
        .select({ id: sessions.campaignId })
        .from(sessions)
        .where(eq(sessions.id, sessionId))
        .get()
    : pollId
      ? db(env)
          .select({ id: datePolls.campaignId })
          .from(datePolls)
          .where(eq(datePolls.id, pollId))
          .get()
      : logId !== undefined
        ? db(env)
            .select({ id: sessions.campaignId })
            .from(sessionLogs)
            .innerJoin(sessions, eq(sessions.id, sessionLogs.sessionId))
            .where(eq(sessionLogs.id, logId))
            .get()
        : undefined
  const id = (await about)?.id ?? campaignId
  return id ? db(env).select().from(campaigns).where(eq(campaigns.id, id)).get() : undefined
}
