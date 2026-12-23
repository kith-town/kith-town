import type { Env } from '../env.ts'
import { FIRST_CIRCLE_ID } from '../circles/index.ts'
import type { MessagePayload } from '../attendance/render.ts'
import { SETTING_KEYS, getSetting, requireGuildId } from '../db/settings.ts'
import { adminUser, dmOnce } from '../discord/admin-dm.ts'
import { throughGovernor } from '../discord/governor.ts'
import { postMessage, refusesChannel } from '../discord/rest.ts'
import { claim, record, release } from '../projection/publications.ts'

interface Notice {
  targetId: string
  label: string
  payload: MessagePayload
  circleId: string
}

/**
 * Says something is wrong with Kith itself, once per `targetId`/`label`: in
 * the alerts channel, or to the first circle's admin when there is none or
 * Discord won't have Kith post there. Never for what is one campaign's or one
 * circle's to fix: that is `tellAdminOnce`'s, or the GM's.
 */
export async function tellKithOnce(env: Env, about: Omit<Notice, 'circleId'>): Promise<void> {
  const notice = { ...about, circleId: FIRST_CIRCLE_ID }
  // `cf dev` reads production's vars, and its trouble is nobody else's.
  if (env.ENVIRONMENT === 'production' && env.ALERTS_CHANNEL_ID) {
    try {
      await postOnce(env, env.ALERTS_CHANNEL_ID, notice)
      return
    } catch (error) {
      if (!refusesChannel(error)) throw error
      console.error('alerts channel refused', error)
    }
  }
  await tellAdminOnce(env, notice)
}

/**
 * Tells whoever runs a circle that something broke, once per
 * `targetId`/`label`: by DM, or in the approvals channel (else Staging) when
 * nobody is named in Settings or their DMs are closed.
 */
export async function tellAdminOnce(
  env: Env,
  { targetId, label, payload, circleId }: Notice
): Promise<void> {
  const admin = await adminUser(env, circleId)
  const sent = admin
    ? await dmOnce(env, { to: admin, targetId, label, payload, circleId })
    : { outcome: 'closed' as const }
  if (sent.outcome !== 'closed') return
  const channelId =
    (await getSetting<string>(env, SETTING_KEYS.approvalsChannelId, circleId)) ??
    (await getSetting<string>(env, SETTING_KEYS.stagingChannelId, circleId))
  if (channelId) await postOnce(env, channelId, { targetId, label, payload, circleId })
}

/** Posts a notice in a channel, claimed first so it goes up once. */
export async function postOnce(
  env: Env,
  channelId: string,
  { targetId, label, payload, circleId }: Notice
): Promise<void> {
  const ref = {
    surface: 'discord',
    kind: 'message',
    targetId,
    label: `${label}:channel`
  } as const
  const { mine } = await claim(env, ref, channelId)
  if (!mine) return
  try {
    const guildId = await requireGuildId(env, circleId)
    const id = (await throughGovernor(env, guildId, () => postMessage(env, channelId, payload))).id
    await record(env, ref, id)
  } catch (error) {
    await release(env, ref)
    throw error
  }
}
