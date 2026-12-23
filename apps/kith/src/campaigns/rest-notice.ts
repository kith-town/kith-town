import { and, eq, sql } from 'drizzle-orm'
import { circleOf } from '../circles/index.ts'
import { db, schema } from '../db/index.ts'
import { SETTING_KEYS, getSetting } from '../db/settings.ts'
import { throughGovernor } from '../discord/governor.ts'
import { escapeMarkdown } from '../discord/markdown.ts'
import { asDiscordFailure, postMessage } from '../discord/rest.ts'
import type { Env } from '../env.ts'
import {
  claimOrRetry,
  onceNonce,
  record,
  recordFailure,
  release
} from '../projection/publications.ts'
import type { CampaignState } from './lifecycle.ts'

/**
 * The word, in a campaign's own Discord channel, that it is on a break or back
 * on. A campaign with no channel says it on its page alone.
 */
export const REST_NOTICE_JOB = 'campaign.rest-notice'

/** Long enough that a break pressed by mistake is taken back before anybody hears of it. */
const WAIT_SECONDS = 120

/**
 * For the batch that moves the campaign: arms the notice, or, where the
 * opposite one is still waiting, drops that instead. The channel then knows
 * already how it stands.
 */
export function restNotice(
  env: Env,
  campaign: typeof schema.campaigns.$inferSelect,
  to: CampaignState
) {
  const back = campaign.state === 'HIATUS' && to === 'RUNNING'
  if (campaign.discordChannelId === null || campaign.staging === 1 || !(back || to === 'HIATUS'))
    return []
  const { jobs } = schema
  const d = db(env)
  // Never tried: one that was may have reached Discord, so the channel needs the word that follows.
  const unsent = and(
    eq(jobs.kind, REST_NOTICE_JOB),
    eq(jobs.state, 'pending'),
    eq(jobs.attempts, 0),
    sql`json_extract(${jobs.payload}, '$.campaignId') = ${campaign.id}`
  )
  const said = sql`json_extract(${jobs.payload}, '$.to')`
  const both = d
    .select({ n: sql`count(DISTINCT ${said})` })
    .from(jobs)
    .where(unsent)
  // Two presses at once read the same row, and arm the one job.
  const id = `${REST_NOTICE_JOB}:${campaign.id}:${to}:${campaign.updatedAt}`
  return [
    d
      .insert(jobs)
      .values({
        id,
        kind: REST_NOTICE_JOB,
        payload: { campaignId: campaign.id, to },
        idempotencyKey: id,
        runAt: Math.floor(Date.now() / 1000) + WAIT_SECONDS
      })
      .onConflictDoNothing(),
    // One of each, unsent: neither has anything to say. Settled in the batch, as the clock may take either first.
    d.delete(jobs).where(and(unsent, sql`(${both}) > 1`))
  ]
}

/** The job: say it once, and only while it is still so. */
export async function postRestNotice(env: Env, jobId: string, payload: unknown): Promise<void> {
  const { campaignId, to } = payload as { campaignId?: string; to?: CampaignState }
  if (!campaignId) throw new Error(`${REST_NOTICE_JOB} doesn't say which campaign`)
  const campaign = await db(env)
    .select()
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .get()
  const channel = campaign?.discordChannelId
  if (!campaign || !channel || campaign.staging === 1 || campaign.state !== to) return
  const guildId = await getSetting<string>(env, SETTING_KEYS.guildId, circleOf(campaign))
  // Its circle has no server any more.
  if (!guildId) return
  const ref = {
    surface: 'discord',
    kind: 'message',
    targetId: campaignId,
    label: `rest:${jobId.split(':').slice(-2).join(':')}`
  } as const
  const once = await onceNonce(ref)
  if (!(await claimOrRetry(env, ref, channel)).mine) return
  const name = escapeMarkdown(campaign.name)
  try {
    const message = await throughGovernor(env, guildId, () =>
      postMessage(env, channel, {
        content:
          to === 'HIATUS'
            ? `**${name} is on a break.** Its sessions are off everybody’s calendar until it’s back.`
            : `**${name} is back on.** Its sessions are on everybody’s calendar again.`,
        allowed_mentions: { parse: [], roles: [] },
        ...once
      })
    )
    await record(env, ref, message.id)
  } catch (error) {
    // Refused, nothing went up. Anything else may have posted, and is sent again as the same message.
    const failure = asDiscordFailure(error)
    if (failure && failure.status >= 400 && failure.status < 500) await release(env, ref)
    else await recordFailure(env, ref, String(error))
    throw error
  }
}
