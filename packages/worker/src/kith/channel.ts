// The Discord channel Kith has for a campaign, bound on the site too (see ./index.ts).
import type { CampaignCopy } from '@kithtown/client'
import { type CampaignSite, rowOf } from './site'

/** How long before a channel that could not be bound is tried again. */
const TRY_AGAIN_MS = 3_600_000

/**
 * Bind Kith's `channel` to campaign `id`, or let go of it when Kith has none. Each channel Kith
 * gives is bound once, so one let go here stays so until Kith's changes: the old one is then let go
 * at once, so two campaigns may swap. One bound by hand stays as it is. A channel is its first
 * campaign's: another Kith gives it to goes without, and is tried again hourly. A hidden campaign
 * may lose its to another, and is tried again once it shows. Best effort: a campaign plays on
 * without one.
 */
export async function keepChannel(
  { sql, channels }: Pick<CampaignSite, 'sql' | 'channels'>,
  id: string,
  channel: CampaignCopy['channel'],
  now: number
): Promise<void> {
  if (channels === undefined) return
  try {
    const row = await rowOf(sql, id)
    if (row === null || row.kith_campaign_id === null) return
    const was = await channels.ofKith(id)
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
    const holder = await channels.holder(channelId)
    const tried =
      row.channel_tried === channelId && now - (row.channel_tried_at ?? 0) < TRY_AGAIN_MS
    if (holder !== id && tried) return
    // Its own already, bound by hand: it takes Kith's news too.
    if (holder === id || (holder === null && (await channels.bind(id, channel)))) {
      await sql.run(
        `update kith_campaigns set channel_id = ?, channel_tried = null, channel_tried_at = null
         where id = ? and kith_campaign_id = ?`,
        channelId,
        id,
        row.kith_campaign_id
      )
      await sql.run(
        `update kith_campaigns set channel_id = null where channel_id = ? and id <> ?
           and kith_campaign_id in (select kith_campaign_id from kith_away)`,
        channelId,
        id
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
