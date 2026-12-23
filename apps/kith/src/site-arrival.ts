import type { Env } from './env.ts'
import type { PersonId } from './people.ts'
import type { Site } from './sites.ts'
import { PLACE_JOB } from './jobs/place.ts'

/** How long a claim on a campaign being made on a site counts (`site_making`): past what a site gets to answer, and a Worker's late work after it. */
export const MAKING_SECONDS = 120

/** The audit entry of a campaign its GM had here before they put it on a game site: never one to go with that. */
export const PICKED = 'campaign.pick'

/**
 * A campaign made here is now on `site` too, at `url`: all it takes to keep that, in one
 * batch, so it is linked whole or not at all. Its page there becomes one of its links (once,
 * however often this is told), its players and a stop sign follow it (`followOnto`), it is
 * no longer one its last site deleted or refused, and a name it was given meanwhile is told there.
 */
export async function linkMade(
  env: Env,
  made: {
    campaignId: string
    site: Site
    /** The site's name, as the link says it. */
    label: string
    url: string
    /** The name the site was given for it. */
    name: string
    /** Its GM had it here already, so the site may answer one it has under another name. */
    already: boolean
    actor: PersonId
  }
): Promise<void> {
  const { campaignId, site, label, url, name, already, actor } = made
  const linkId = crypto.randomUUID()
  await env.DB.batch([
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
    // Given another while the site was at it, or the site answered one of its own: told its name.
    env.DB.prepare(
      `INSERT INTO site_renames (campaign_id, site, name, tried_at)
       SELECT id, ?2, name, 0 FROM campaigns WHERE id = ?1 AND (name != ?3 OR ?4)
       ON CONFLICT DO UPDATE SET name = excluded.name`
    ).bind(campaignId, site, name, already ? 1 : 0),
    ...followOnto(env, {
      sql: 'SELECT ?1 AS campaign_id, ?2 AS site',
      binds: [campaignId, site]
    })
  ])
}

/**
 * What follows a campaign onto a game site it is just linked to, for the batch that
 * links it. Whoever plays in it already gets a seat there by a job each, which asks
 * again while the site can't be reached; and a stop sign that is up shows there too,
 * however long ago it was pressed (`tellStops`).
 *
 * `rows` answers `campaign_id` and `site`, or nothing when there is nothing to do.
 */
export function followOnto(
  env: Env,
  rows: { sql: string; binds: readonly (string | number)[] }
): D1PreparedStatement[] {
  return [
    // As `placeJob` makes them; the job itself knows who has no place to seat.
    env.DB.prepare(
      `INSERT INTO jobs (id, kind, payload, run_at, idempotency_key)
       SELECT '${PLACE_JOB}:linked:' || user_id || ':' || campaign_id, '${PLACE_JOB}',
         json_object('userId', user_id, 'campaignId', campaign_id, 'change', 'linked'),
         unixepoch(), '${PLACE_JOB}:linked:' || user_id || ':' || campaign_id
       FROM (
         SELECT m.user_id, m.campaign_id FROM campaign_members m WHERE m.role = 'player'
         UNION
         SELECT s.user_id, s.target_id FROM signups s
         JOIN campaigns c ON c.id = s.target_id AND c.state = 'FORMING'
         WHERE s.target_type = 'campaign_forming' AND s.state = 'in'
       )
       WHERE campaign_id = (SELECT campaign_id FROM (${rows.sql}))
       ON CONFLICT (id) DO UPDATE SET run_at = excluded.run_at, state = 'pending',
         attempts = 0, last_error = NULL`
    ).bind(...rows.binds),
    env.DB.prepare(
      `INSERT INTO site_stops (campaign_id, site, tried_at, asks)
       SELECT campaign_id, site, 0, 1 FROM (${rows.sql}) linked
         WHERE EXISTS (SELECT 1 FROM stop_signs WHERE game_kind = 'campaign'
           AND game_id = linked.campaign_id AND lifted_at IS NULL)
       ON CONFLICT DO UPDATE SET tried_at = 0, asks = asks + 1`
    ).bind(...rows.binds)
  ]
}
