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
import { longDay } from './days.ts'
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
  const unsent = unsentFor(campaign.id)
  const said = sql`json_extract(${jobs.payload}, '$.to')`
  const both = d
    .select({ n: sql`count(DISTINCT ${said})` })
    .from(jobs)
    .where(unsent)
  return [
    armed(env, campaign, to),
    // One of each, unsent: neither has anything to say. Settled in the batch, as the clock may take either first.
    d.delete(jobs).where(and(unsent, sql`(${both}) > 1`))
  ]
}

/** For the batch that gives a break another return date: the word that says when. One still waiting reads it itself. */
export async function newDateNotice(env: Env, campaign: typeof schema.campaigns.$inferSelect) {
  if (campaign.discordChannelId === null || campaign.staging === 1) return []
  const waiting = await db(env)
    .select({ id: schema.jobs.id })
    .from(schema.jobs)
    .where(waitingFor(campaign.id))
    .get()
  return waiting ? [] : [armed(env, campaign, 'HIATUS', { redated: true })]
}

/** Not sent yet, whatever it says. */
function waitingFor(campaignId: string) {
  const { jobs } = schema
  // Never tried: one that was may have reached Discord, so the channel needs the word that follows.
  return and(
    eq(jobs.kind, REST_NOTICE_JOB),
    eq(jobs.state, 'pending'),
    eq(jobs.attempts, 0),
    sql`json_extract(${jobs.payload}, '$.campaignId') = ${campaignId}`
  )
}

/** The same, less news of a date alone. */
function unsentFor(campaignId: string) {
  const { jobs } = schema
  return and(
    waitingFor(campaignId),
    // News of a date alone: its channel has heard of the break already, and still has to hear that it's over.
    sql`json_extract(${jobs.payload}, '$.redated') IS NULL`
  )
}

function armed(
  env: Env,
  campaign: typeof schema.campaigns.$inferSelect,
  to: CampaignState,
  more: { redated?: true } = {}
) {
  // Two presses at once read the same row, and arm the one job.
  const id = `${REST_NOTICE_JOB}:${campaign.id}:${to}:${campaign.updatedAt}`
  return db(env)
    .insert(schema.jobs)
    .values({
      id,
      kind: REST_NOTICE_JOB,
      payload: { campaignId: campaign.id, to, ...more },
      idempotencyKey: id,
      runAt: Math.floor(Date.now() / 1000) + WAIT_SECONDS
    })
    .onConflictDoNothing()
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
            ? `**${name} is on a break${campaign.backOn ? ` until ${longDay(campaign.backOn)}` : ''}.** Its sessions are off everybody’s calendar until ${campaign.backOn ? 'then' : 'it’s back'}.`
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
