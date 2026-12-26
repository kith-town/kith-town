import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import type { Site } from './index.ts'

/** How long a claim on a campaign being made on a site counts (`site_making`): past what a site gets to answer, and a Worker's late work after it. */
export const MAKING_SECONDS = 120

/** The audit entry of a campaign its GM had here before they put it on a game site: never one to go with that. */
export const PICKED = 'campaign.pick'

/**
 * A campaign made here is now on `site` too, at `url`: all it takes to keep that, in one
 * batch, so it is linked whole or not at all. Its page there becomes one of its links (once,
 * however often this is told), a stop sign follows it (`followOnto`), and it is no longer one
 * its last site deleted or refused.
 */
export function linkMade(
  env: Env,
  made: {
    campaignId: string
    site: Site
    /** The site's name, as the link says it. */
    label: string
    url: string
    actor: PersonId
  }
): D1PreparedStatement[] {
  const { campaignId, site, label, url, actor } = made
  const linkId = crypto.randomUUID()
  return [
    env.DB.prepare(
      `INSERT INTO links (id, target_type, target_id, label, url, kind, visibility, position)
       SELECT ?1, 'campaign', id, ?3, ?4, 'vtt', 'members',
         (SELECT COALESCE(MAX(position), 0) + 1 FROM links
          WHERE target_type = 'campaign' AND target_id = ?2)
       FROM campaigns WHERE id = ?2 AND NOT EXISTS (SELECT 1 FROM links
         WHERE target_type = 'campaign' AND target_id = ?2 AND url = ?4)`
    ).bind(linkId, campaignId, label, url),
    env.DB.prepare(
      `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail)
       SELECT ?1, ?2, 'link.add', 'link', ?3, ?4 WHERE EXISTS (SELECT 1 FROM links WHERE id = ?3)`
    ).bind(
      crypto.randomUUID(),
      actor,
      linkId,
      JSON.stringify({
        targetType: 'campaign',
        targetId: campaignId,
        label,
        url,
        visibility: 'members'
      })
    ),
    env.DB.prepare('DELETE FROM site_gone WHERE campaign_id = ?').bind(campaignId),
    // The site campaign one site refused it for once is nothing to it now: never answered for it.
    env.DB.prepare("DELETE FROM site_backports WHERE campaign_id = ? AND state = 'refused'").bind(
      campaignId
    ),
    followOnto(env, {
      sql: 'SELECT ?1 AS campaign_id, ?2 AS site',
      binds: [campaignId, site]
    })
  ]
}

/**
 * For the batch that links a campaign to a game site: a stop sign that is up shows there too,
 * however long ago it was pressed (`tellStops`). Everything else about it is in its copy.
 *
 * `rows` answers `campaign_id` and `site`, or nothing when there is nothing to do.
 */
export function followOnto(
  env: Env,
  rows: { sql: string; binds: readonly (string | number)[] }
): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO site_stops (campaign_id, site, tried_at, asks)
     SELECT campaign_id, site, 0, 1 FROM (${rows.sql}) linked
       WHERE EXISTS (SELECT 1 FROM stop_signs WHERE game_kind = 'campaign'
         AND game_id = linked.campaign_id AND lifted_at IS NULL)
     ON CONFLICT DO UPDATE SET tried_at = 0, asks = asks + 1`
  ).bind(...rows.binds)
}
