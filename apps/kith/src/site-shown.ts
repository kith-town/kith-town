/**
 * A campaign hidden with its GM's switched off account (`src/privacy/switch-off.ts`)
 * is hidden on the game sites too, and shown there again with it: each site
 * keeps its own campaign and everybody's characters, and only stops showing
 * the one linked to the Kith campaign it is told of (`KithSite.shown`).
 *
 * Every minute, what each site was last told is held against what is so now. A
 * site away, or not taking this yet, is asked again later; nothing is lost.
 */
import type { Env } from './env.ts'
import { SITE_IDS, SITES, type Site, withTimeout } from './sites.ts'

/** How long before a site that didn't answer is asked again. */
const RETRY_SECONDS = 600
/** How many campaigns one run tells a site of. */
const BATCH = 10

/** Every hidden campaign, and every one the site was told of: how each should be there. */
const WANTED = `SELECT id, 1 AS hidden FROM campaigns WHERE off_at IS NOT NULL
  UNION
  SELECT campaign_id, EXISTS (SELECT 1 FROM campaigns c WHERE c.id = campaign_id AND c.off_at IS NOT NULL)
  FROM site_shown WHERE site = ?1`

/** No site takes an id over 64 characters (`KITH_ID`), so none has such a campaign linked. */
export async function tellSites(env: Env, now: Date): Promise<void> {
  const seconds = Math.floor(now.getTime() / 1000)
  await Promise.all(
    SITE_IDS.filter(site => SITES[site].binding(env) !== undefined).map(async site => {
      const { results } = await env.DB.prepare(
        `SELECT w.id, w.hidden FROM (${WANTED}) w
         WHERE length(w.id) <= 64 AND NOT EXISTS (SELECT 1 FROM site_shown t
           WHERE t.campaign_id = w.id AND t.site = ?1 AND t.hidden = w.hidden
             AND (t.answered = 1 OR t.tried_at > ?2))
           -- Its copy there says so (\`src/campaign-copy.ts\`).
           AND NOT EXISTS (SELECT 1 FROM site_links l WHERE l.campaign_id = w.id AND l.site = ?1)
         LIMIT ?3`
      )
        .bind(site, seconds - RETRY_SECONDS, BATCH)
        .all<{ id: string; hidden: number }>()
      await Promise.all(results.map(row => tell(env, site, row.id, row.hidden, seconds)))
    })
  )
}

async function tell(env: Env, site: Site, id: string, hidden: number, at: number): Promise<void> {
  // Kept before the call: one that lands but never answers is still put right later.
  await env.DB.prepare(
    `INSERT INTO site_shown (campaign_id, site, hidden, tried_at, answered) VALUES (?, ?, ?, ?, 0)
     ON CONFLICT DO UPDATE SET hidden = excluded.hidden, tried_at = excluded.tried_at, answered = 0`
  )
    .bind(id, site, hidden, at)
    .run()
  try {
    const answer = await withTimeout(
      SITES[site].binding(env)!.shown({ kithCampaignId: id, shown: hidden === 0 })
    )
    if (answer?.ok !== true) throw new Error('not taken')
  } catch (error) {
    console.error(`${site} not told a campaign is ${hidden ? 'hidden' : 'shown'}`, id, error)
    return
  }
  const said = 'campaign_id = ? AND site = ? AND hidden = ? AND tried_at = ?'
  await env.DB.prepare(
    hidden
      ? `UPDATE site_shown SET answered = 1 WHERE ${said}`
      : // Shown there again, as any campaign is: nothing more to keep.
        `DELETE FROM site_shown WHERE ${said}`
  )
    .bind(id, site, hidden, at)
    .run()
}
