// Campaigns that come and go with Kith (see ./index.ts). Deleting a Kith account hides the
// campaigns only that person runs, there and on the sites, until they sign in to Kith again.
import type { Sql } from '../d1/sql'
import { type CampaignSite, linkedTo } from './site'
import { notAwaySql } from './tables'

type AwaySite = Pick<CampaignSite, 'sql' | 'hide' | 'show' | 'shown'>

/** Whether campaign `id` is hidden with its Kith campaign just now. */
export async function isAway(sql: Sql, id: string): Promise<boolean> {
  const row = await sql.first<{ shows: number }>(`select ${notAwaySql('?')} as shows`, id)
  return row?.shows === 0
}

/**
 * Kith's word on whether a campaign shows. Hidden: its doors close first, then the site hands its
 * players what is theirs. Shown: that comes back first, then the doors open. Kith asks until this
 * is done, and either half done again finishes what the last try left.
 */
export async function keepShown(
  site: AwaySite,
  kithCampaignId: string,
  shows: boolean,
  now: number
): Promise<void> {
  const { sql } = site
  if (!shows) {
    // A later time than any before, so a showing still under way leaves it standing.
    await sql.run(
      `insert into kith_away (kith_campaign_id, away_at) values (?, ?)
       on conflict (kith_campaign_id) do update set away_at = max(excluded.away_at, away_at + 1)`,
      kithCampaignId,
      now
    )
    for (const id of await linkedTo(sql, kithCampaignId)) await site.hide(id)
    return
  }
  const away = await sql.first<{ away_at: number }>(
    'select away_at from kith_away where kith_campaign_id = ?',
    kithCampaignId
  )
  if (away === null) return
  const ids = await linkedTo(sql, kithCampaignId)
  for (const id of ids) await site.show?.(id)
  const opened = await sql.first(
    'delete from kith_away where kith_campaign_id = ? and away_at = ? returning 1 as opened',
    kithCampaignId,
    away.away_at
  )
  // Hidden again meanwhile: what just came back goes home once more.
  for (const id of ids)
    if (opened !== null) await site.shown?.(id)
    else if (await isAway(sql, id)) await site.hide(id)
}
