// The Discord channel Kith has for a campaign, bound on the site too (see ./index.ts).
import type { CampaignCopy } from '@kithtown/client'
import { type CampaignSite, rowOf } from './site'

/** How long before a channel that could not be bound is tried again. */
const TRY_AGAIN_MS = 3_600_000

/**
 * Bind Kith's `channel` to campaign `id`, or let go of it when Kith has none. Each channel Kith
 * gives is bound once, so one let go here stays so until Kith's changes: the old one is then let go
 * at once. One bound by hand stays as it is. Campaigns may share a channel. One that can't be bound
 * just now is tried again hourly. Best effort: a campaign plays on without one.
 */
export async function keepChannel(
  { sql, channels }: Pick<CampaignSite, 'sql' | 'channels'>,
  id: string,
  channel: CampaignCopy['channel'],
  now: number
): Promise<void> {
  if (channels === undefined) return
  try {
    const [row, was] = await Promise.all([rowOf(sql, id), channels.ofKith(id)])
    if (row === null || row.kith_campaign_id === null) return
    if (channel === null) {
      if (was !== null) await channels.unbind(id, was)
      await sql.run(
        `update kith_campaigns set channel_id = null, channel_tried = null, channel_tried_at = null
         where id = ?`,
        id
      )
      return
    }
    const { channelId } = channel
    if (row.channel_id === channelId) return
    if (was !== null && was !== channelId) await channels.unbind(id, was)
    // Its own already, bound by hand: it takes Kith's news too.
    const has = await channels.has(id, channelId)
    const tried =
      row.channel_tried === channelId && now - (row.channel_tried_at ?? 0) < TRY_AGAIN_MS
    if (!has && tried) return
    if (has || (await channels.bind(id, channel))) {
      await sql.run(
        `update kith_campaigns set channel_id = ?, channel_tried = null, channel_tried_at = null
         where id = ? and kith_campaign_id = ?`,
        channelId,
        id,
        row.kith_campaign_id
      )
      return
    }
    await sql.run(
      `update kith_campaigns set channel_id = null, channel_tried = ?, channel_tried_at = ?
       where id = ? and kith_campaign_id = ?`,
      channelId,
      now,
      id,
      row.kith_campaign_id
    )
  } catch (error) {
    console.warn('[kith] a campaign’s channel was not bound', id, error)
  }
}
