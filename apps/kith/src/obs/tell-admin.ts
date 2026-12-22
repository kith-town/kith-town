import type { Env } from '../env.ts'
import type { MessagePayload } from '../attendance/render.ts'
import { SETTING_KEYS, getSetting, requireGuildId } from '../db/settings.ts'
import { adminUser, dmOnce } from '../discord/admin-dm.ts'
import { throughGovernor } from '../discord/governor.ts'
import { postMessage } from '../discord/rest.ts'
import { claim, record, release } from '../projection/publications.ts'

/**
 * Tells whoever runs a circle that something broke, once per
 * `targetId`/`label`: by DM, or in the approvals channel (else Staging) when
 * nobody is named in Settings or their DMs are closed.
 */
export async function tellAdminOnce(
  env: Env,
  {
    targetId,
    label,
    payload,
    circleId
  }: { targetId: string; label: string; payload: MessagePayload; circleId: string }
): Promise<void> {
  const admin = await adminUser(env, circleId)
  const sent = admin
    ? await dmOnce(env, { to: admin, targetId, label, payload, circleId })
    : { outcome: 'closed' as const }
  if (sent.outcome !== 'closed') return
  const channelId =
    (await getSetting<string>(env, SETTING_KEYS.approvalsChannelId, circleId)) ??
    (await getSetting<string>(env, SETTING_KEYS.stagingChannelId, circleId))
  if (!channelId) return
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
