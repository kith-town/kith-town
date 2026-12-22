/**
 * A campaign deleted on its game site (Jrvs, Dec 22: "Remove empty, offer to
 * conclude others"). The site says so through KithGateway
 * (`POST /v1/site-campaign-gone`) as the GM who deleted it. Kith's own campaign
 * goes too if it is empty (`EMPTY`) and no other site has one linked to it; otherwise its GM finds it in their Inbox, to conclude or keep.
 */
import type { z } from '@hono/zod-openapi'
import type { InboxItem } from './api/v1/schemas.ts'
import { transition } from './campaigns/lifecycle.ts'
import { FIRST_CIRCLE_ID } from './db/schema.ts'
import type { Env } from './env.ts'
import { canAct } from './hub/visibility.ts'
import { SEAT_JOBS } from './site-seats.ts'
import { SITE_ORIGINS } from './origins.ts'
import type { PersonId } from './people.ts'
import { enqueueUnprojection } from './projection/outbox.ts'
import { SITE_IDS, SITES, type Site, TAKES_WITHOUT_DISCORD, withTimeout } from './sites.ts'
import { siteNamesOf } from './site-names.ts'

/** What became of Kith's campaign: gone too, its GM asked, or left as it is. */
export type SiteGoneAnswer = { outcome: 'removed' | 'asked' | 'kept' }

export async function siteCampaignGone(
  env: Env,
  site: Site,
  campaignId: string,
  viewer: PersonId
): Promise<SiteGoneAnswer> {
  const campaign = await env.DB.prepare(
    'SELECT state, coalesce(circle_id, ?2) AS circle_id FROM campaigns WHERE id = ?1'
  )
    .bind(campaignId, FIRST_CIRCLE_ID)
    .first<{ state: string; circle_id: string }>()
  if (!campaign || campaign.state === 'CONCLUDED') return { outcome: 'kept' }
  if (!(await canAct(env, viewer, { circleId: campaign.circle_id, campaignId })))
    return { outcome: 'kept' }
  const elsewhere = await linkedElsewhere(env, site, campaignId, viewer)
  // Still played on the other site: nothing here is over.
  if (elsewhere === 'yes') return { outcome: 'kept' }
  if (elsewhere === 'no') {
    // In one batch, and each only while it is still empty: something put in meanwhile keeps it all.
    const run = (sql: string, ...more: string[]) =>
      env.DB.prepare(`${sql} AND ${EMPTY}`).bind(campaignId, ...more)
    const gone = await env.DB.batch([
      run(
        `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail)
         SELECT ?2, ?3, 'campaign.remove', 'campaign', id, json_object('site', ?4)
         FROM campaigns WHERE id = ?1`,
        crypto.randomUUID(),
        viewer,
        site
      ),
      // Kept by its id alone, which the next campaign of that name may take.
      run("DELETE FROM signups WHERE target_type = 'campaign_forming' AND target_id = ?1"),
      run("DELETE FROM links WHERE target_type = 'campaign' AND target_id = ?1"),
      run('DELETE FROM site_gone WHERE campaign_id = ?1'),
      run('DELETE FROM site_renames WHERE campaign_id = ?1'),
      run('DELETE FROM site_stops WHERE campaign_id = ?1'),
      run('DELETE FROM seat_asks WHERE campaign_id = ?1'),
      run('DELETE FROM site_seats WHERE campaign_id = ?1'),
      run(`DELETE FROM jobs WHERE ${SEAT_JOBS} AND json_extract(payload, '$.campaignId') = ?1`),
      run('DELETE FROM campaigns WHERE id = ?1')
    ])
    if (gone.at(-1)?.meta.changes) return { outcome: 'removed' }
  }
  await env.DB.prepare(
    `INSERT INTO site_gone (campaign_id, site) VALUES (?, ?)
     ON CONFLICT DO UPDATE SET site = excluded.site, gone_at = excluded.gone_at`
  )
    .bind(campaignId, site)
    .run()
  return { outcome: 'asked' }
}

/**
 * A campaign (`?1`) nobody would miss: never met and no date for it, nobody
 * signed up or was seated on Kith, and nothing written or asked there. Players
 * the site seated (`via` in their audit row) are not counted, nor is its own link.
 */
const EMPTY = `NOT EXISTS (SELECT 1 FROM sessions WHERE campaign_id = ?1 AND state != 'CANCELLED')
  AND NOT EXISTS (SELECT 1 FROM date_polls WHERE campaign_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM surveys WHERE campaign_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM signups WHERE target_type = 'campaign_forming' AND target_id = ?1 AND state != 'out')
  AND NOT EXISTS (SELECT 1 FROM interest_claims WHERE target_type = 'campaign_forming' AND target_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM pages WHERE target_type = 'campaign' AND target_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM words WHERE collection = 'games' AND slug = ?1)
  AND NOT EXISTS (SELECT 1 FROM suggestions WHERE game_kind = 'campaign' AND game_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM campaign_lines WHERE campaign_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM stop_signs WHERE game_kind = 'campaign' AND game_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM links WHERE target_type = 'campaign' AND target_id = ?1
    AND url NOT LIKE '${SITE_ORIGINS.salvageunion}/%' AND url NOT LIKE '${SITE_ORIGINS['duality-town']}/%')
  AND NOT EXISTS (SELECT 1 FROM audit_log a JOIN campaign_members m
    ON m.campaign_id = ?1 AND m.role = 'player' AND m.user_id = json_extract(a.detail, '$.userId')
    WHERE a.target_type = 'campaign' AND a.target_id = ?1 AND a.action = 'member.add'
      AND coalesce(json_extract(a.detail, '$.via'), '') != 'site'
      AND json_extract(a.detail, '$.after.merged') IS NULL)`

/** The site that asks waits eight seconds for its answer (`KITH_TIMEOUT_MS`): well inside that. */
const ELSEWHERE_MS = 4_000

/** Whether another game site has a campaign linked to it: `unsure` when one can't say. */
export async function linkedElsewhere(
  env: Env,
  site: Site,
  campaignId: string,
  viewer: PersonId
): Promise<'yes' | 'no' | 'unsure'> {
  const answers = await Promise.all(
    SITE_IDS.filter(other => other !== site).map(async other => {
      const binding = SITES[other].binding(env)
      if (binding === undefined) return 'unsure' as const
      try {
        const names = await siteNamesOf(env, viewer, TAKES_WITHOUT_DISCORD.has(other))
        const answer = await withTimeout(
          binding.seated({ ...names, kithCampaignId: campaignId }),
          ELSEWHERE_MS
        )
        return answer.gm !== null || answer.several ? ('yes' as const) : ('no' as const)
      } catch (error) {
        console.error(`${other} could not say whether it has`, campaignId, error)
        return 'unsure' as const
      }
    })
  )
  return answers.includes('yes') ? 'yes' : answers.includes('unsure') ? 'unsure' : 'no'
}

/**
 * The campaigns a person runs that were deleted on their game site, for their
 * Inbox: one concluded too while it still has dates, so concluding can be finished.
 */
export async function goneFromSites(
  env: Env,
  person: PersonId
): Promise<z.infer<typeof InboxItem>[]> {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.name, coalesce(c.circle_id, ?2) AS circle_id, g.site, g.gone_at
     FROM site_gone g JOIN campaigns c ON c.id = g.campaign_id
     WHERE c.off_at IS NULL AND (c.state != 'CONCLUDED' OR EXISTS (
         SELECT 1 FROM sessions s WHERE s.campaign_id = c.id AND s.starts_at > unixepoch()
           AND s.state NOT IN ('CANCELLED', 'PLAYED'))) AND (
       EXISTS (SELECT 1 FROM campaign_members m WHERE m.campaign_id = c.id AND m.user_id = ?1 AND m.role = 'gm')
       OR EXISTS (SELECT 1 FROM circles WHERE id = coalesce(c.circle_id, ?2) AND owner_user_id = ?1))`
  )
    .bind(person, FIRST_CIRCLE_ID)
    .all<{ id: string; name: string; circle_id: string; site: Site; gone_at: number }>()
  return results.map(row => ({
    kind: 'site-gone' as const,
    id: `site-gone:${row.id}`,
    at: row.gone_at,
    circleId: row.circle_id,
    table: { id: row.id, name: row.name },
    site: SITES[row.site].name
  }))
}

/**
 * Its GM's answer: concluded, or kept. False when there is nothing of theirs to
 * answer. The question goes last, so an answer that failed partway can be given again.
 */
export async function answerGone(
  env: Env,
  campaignId: string,
  person: PersonId,
  conclude: boolean
): Promise<boolean> {
  const asked = await goneFromSites(env, person)
  if (!asked.some(item => item.table?.id === campaignId)) return false
  const row = await env.DB.prepare('SELECT state FROM campaigns WHERE id = ?')
    .bind(campaignId)
    .first<{ state: string }>()
  const answered = env.DB.prepare('DELETE FROM site_gone WHERE campaign_id = ?').bind(campaignId)
  // Concluding is final, so one that is concluded already is finished off whatever they say.
  if (!conclude && row?.state !== 'CONCLUDED') {
    await answered.run()
    return true
  }
  // One that met before it was started passes through RUNNING, the only way to its end.
  if (row?.state === 'FORMING') await transition(env, campaignId, 'RUNNING', person)
  await transition(env, campaignId, 'CONCLUDED', person)
  // Over, so its dates still to come are off, and nobody is reminded of one or asked about it.
  const { results: toCome } = await env.DB.prepare(`SELECT id FROM sessions WHERE ${TO_COME}`)
    .bind(campaignId)
    .all<{ id: string }>()
  for (const { id } of toCome) await enqueueUnprojection(env, id)
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail)
       SELECT lower(hex(randomblob(16))), ?2, 'session.cancel', 'session', id,
         json_object('before', state, 'after', 'CANCELLED')
       FROM sessions WHERE ${TO_COME}`
    ).bind(campaignId, person),
    // Nor is another date still voted on for one (`closePollsFor`).
    env.DB.prepare(`UPDATE poll_dates SET outcome = 'lost' WHERE poll_id IN (${MOVING})`).bind(
      campaignId
    ),
    env.DB.prepare(
      `UPDATE date_polls SET status = 'closed', updated_at = unixepoch() WHERE id IN (${MOVING})`
    ).bind(campaignId),
    env.DB.prepare(
      `UPDATE sessions SET state = 'CANCELLED', updated_at = unixepoch() WHERE ${TO_COME}`
    ).bind(campaignId),
    answered
  ])
  return true
}

/** A campaign's (`?1`) dates still to come. */
const TO_COME = `campaign_id = ?1 AND starts_at > unixepoch()
  AND state NOT IN ('CANCELLED', 'PLAYED')`

/** The polls still open to move one of those. */
const MOVING = `SELECT id FROM date_polls WHERE status = 'open'
  AND target_session_id IN (SELECT id FROM sessions WHERE ${TO_COME})`
