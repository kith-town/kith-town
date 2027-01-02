/**
 * A campaign deleted on its game site (Jrvs, Dec 22: "Remove empty, offer to
 * conclude others"). The site says so through KithGateway
 * (`POST /v1/site-campaign-gone`) as the GM who deleted it. Kith's own campaign
 * goes too if it is empty (`EMPTY`) and no other site has one linked to it; otherwise its GM finds it in their Inbox, to conclude or keep.
 */
import type { z } from '@hono/zod-openapi'
import type { InboxItem } from '../api/v1/inbox-schemas.ts'
import { transition } from '../campaigns/lifecycle.ts'
import { SAID_SOMETHING } from '../cms/game-words.ts'
import { eq } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import { FIRST_CIRCLE_ID } from '../db/schema.ts'
import type { Env } from '../env.ts'
import { canAct } from '../hub/visibility.ts'
import { type ArmedJob, rearm, rearmStatement } from '../jobs/arm.ts'
import { NotYet } from '../jobs/not-yet.ts'
import { PLACE_JOB } from '../jobs/place.ts'
import { PICKED } from './arrival.ts'
import { SITE_ORIGINS } from '../origins.ts'
import type { PersonId } from '../people.ts'
import { enqueueUnprojection } from '../projection/outbox.ts'
import { SITES, type Site } from './index.ts'
import { keepCharacters, takeCharactersOff } from './characters.ts'
import { copiedOn } from './links.ts'

/** What became of Kith's campaign: gone too, its GM asked, or left as it is. */
export type SiteGoneAnswer = { outcome: 'removed' | 'asked' | 'kept' }

/** The site can't say who plays whom, which would be lost with the link: ask again. */
export class CharactersUnsaid extends Error {}

export async function siteCampaignGone(
  env: Env,
  site: Site,
  campaignId: string,
  viewer: PersonId,
  /** The link of a site that keeps a copy, which asks before it deletes its own: that goes with it. */
  link?: string
): Promise<SiteGoneAnswer> {
  const campaign = await env.DB.prepare(
    'SELECT state, coalesce(circle_id, ?2) AS circle_id FROM campaigns WHERE id = ?1'
  )
    .bind(campaignId, FIRST_CIRCLE_ID)
    .first<{ state: string; circle_id: string }>()
  if (!campaign || campaign.state === 'CONCLUDED') {
    // Over, and its record not written yet (`keepForGood`).
    if (campaign && link !== undefined) await keepOrRefuse(env, campaignId, site)
    const over = link === undefined ? [] : await deadTies(env, site, campaignId, link)
    if (over !== 'unsure' && over.length > 0) await env.DB.batch(over)
    return { outcome: 'kept' }
  }
  if (!(await canAct(env, viewer, { circleId: campaign.circle_id, campaignId }))) {
    // Whose it is now may still want it for another.
    await rearm(db(env), [letGoJob(campaignId, site)])
    return { outcome: 'kept' }
  }
  const [linked, ties] = await Promise.all([
    copiedOn(env, campaignId),
    deadTies(env, site, campaignId, link)
  ])
  if (ties === 'unsure') await rearm(db(env), [letGoJob(campaignId, site)])
  const letGo = ties === 'unsure' ? [] : ties
  // Still played on the other site: nothing here is over.
  if ([...linked].some(other => other !== site)) {
    if (link !== undefined)
      letGo.push(...takeCharactersOff(env, site, Math.floor(Date.now() / 1000), '?4', campaignId))
    if (letGo.length > 0) await env.DB.batch(letGo)
    return { outcome: 'kept' }
  }
  if (await removeIfEmpty(env, campaignId, viewer, { site })) return { outcome: 'removed' }
  // Who played whom, while the site still has it: its GM may conclude the campaign yet.
  if (link !== undefined) await keepOrRefuse(env, campaignId, site)
  // The question names one site: asked before of another, that one's waits for the same answer.
  const before = await db(env).query.siteGone.findFirst({
    where: eq(schema.siteGone.campaignId, campaignId)
  })
  if (before && before.site !== site)
    await rearm(db(env), [charactersJob(campaignId, before.site, before.goneAt)])
  await env.DB.batch([
    ...letGo,
    env.DB.prepare(
      `INSERT INTO site_gone (campaign_id, site) VALUES (?, ?)
       ON CONFLICT DO UPDATE SET site = excluded.site, gone_at = excluded.gone_at`
    ).bind(campaignId, site)
  ])
  return { outcome: 'asked' }
}

/**
 * Takes a campaign off Kith if it is empty (`EMPTY`), and says whether it did. In one batch, and
 * each only while it is still empty (and `also`, of the campaign `?1`): something put in meanwhile
 * keeps it all.
 */
export async function removeIfEmpty(
  env: Env,
  campaignId: string,
  actor: PersonId | null,
  /** Why it went, kept in its history. */
  why: Record<string, unknown>,
  also = 'true'
): Promise<boolean> {
  const run = (sql: string, ...more: (string | null)[]) =>
    env.DB.prepare(`${sql} AND ${EMPTY} AND ${also}`).bind(campaignId, ...more)
  const gone = await env.DB.batch([
    run(
      `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail)
         SELECT ?2, ?3, 'campaign.remove', 'campaign', id, json(?4)
         FROM campaigns WHERE id = ?1`,
      crypto.randomUUID(),
      actor,
      JSON.stringify(why)
    ),
    // Kept by its id alone, which the next campaign of that name may take.
    run("DELETE FROM signups WHERE target_type = 'campaign_forming' AND target_id = ?1"),
    run("DELETE FROM links WHERE target_type = 'campaign' AND target_id = ?1"),
    run('DELETE FROM site_gone WHERE campaign_id = ?1'),
    run('DELETE FROM site_stops WHERE campaign_id = ?1'),
    run(
      `DELETE FROM jobs WHERE kind = '${PLACE_JOB}' AND json_extract(payload, '$.campaignId') = ?1`
    ),
    run("DELETE FROM words WHERE collection = 'games' AND slug = ?1"),
    run('DELETE FROM campaigns WHERE id = ?1')
  ])
  return Boolean(gone.at(-1)?.meta.changes)
}

async function keepOrRefuse(env: Env, campaignId: string, site: Site): Promise<void> {
  if (await keepCharacters(env, campaignId, site)) return
  throw new CharactersUnsaid(
    `${SITES[site].name} couldn’t say who plays whom, so nothing was deleted. Try again in a few minutes.`
  )
}

export const LET_GO_JOB = 'site.let-go'

/** The characters of one deleted at `goneAt` off the campaign its GM keeps (`charactersOff`), at once. */
const charactersJob = (campaignId: string, site: Site, goneAt: number): ArmedJob => ({
  id: `${LET_GO_JOB}:characters:${site}:${campaignId}:${goneAt}`,
  kind: LET_GO_JOB,
  payload: { campaignId, site, goneAt },
  runAt: Math.floor(Date.now() / 1000)
})

export const letGoJob = (campaignId: string, site: Site): ArmedJob => ({
  id: `${LET_GO_JOB}:${site}:${campaignId}`,
  kind: LET_GO_JOB,
  payload: { campaignId, site },
  runAt: Math.floor(Date.now() / 1000) + 300
})

/** What still ties a campaign to one its site deleted, dropped once it can be. */
export async function letGoAgain(env: Env, payload: Record<string, unknown>): Promise<void> {
  const { campaignId, site, goneAt } = payload as {
    campaignId: string
    site: Site
    goneAt?: number
  }
  if (goneAt !== undefined) return charactersOff(env, site, campaignId, goneAt)
  const ties = await deadTies(env, site, campaignId)
  if (ties === 'unsure') throw new NotYet(3600, `${site} is still linking it`)
  if (ties.length > 0) await env.DB.batch(ties)
}

/**
 * What still ties a campaign to the one deleted on `site`, to be dropped so its GM may
 * link it to another (`tablesToLink`): its row, once linked, and the link to the page
 * there that Kith added (`src/sites/backport.ts`, `alsoMakeOn`). None while the site has another
 * linked to it, and `unsure` while it is still being linked: looked at again by a job (`LET_GO_JOB`).
 */
async function deadTies(
  env: Env,
  site: Site,
  campaignId: string,
  /** Being deleted there now. */
  link?: string
): Promise<D1PreparedStatement[] | 'unsure'> {
  if (link === undefined && (await copiedOn(env, campaignId)).has(site)) return []
  const { name } = SITES[site]
  const [rows, links] = await env.DB.batch<{ id: string; state?: string }>([
    // One its GM has not been shown yet keeps its row, which is all that says whose it is.
    env.DB.prepare(
      `SELECT site_campaign_id AS id, state FROM site_backports WHERE campaign_id = ?1 AND site = ?2
         AND state != 'refused' AND uncovered_at IS NOT NULL`
    ).bind(campaignId, site),
    env.DB.prepare(
      `SELECT id FROM links WHERE target_type = 'campaign' AND target_id = ?1
         AND kind = 'vtt' AND label = ?2 AND url LIKE ?3 || '/campaigns/%'`
    ).bind(campaignId, name, SITE_ORIGINS[site])
  ])
  // Still being linked: what that leaves is read once it has settled.
  if (link === undefined && rows?.results.some(({ state }) => state === 'waiting')) return 'unsure'
  return [
    ...(link === undefined
      ? []
      : [env.DB.prepare('DELETE FROM site_links WHERE id = ?').bind(link)]),
    ...(rows?.results ?? []).map(({ id }) =>
      env.DB.prepare(
        `DELETE FROM site_backports WHERE campaign_id = ?1 AND site = ?2
           AND site_campaign_id = ?3 AND state = 'linked'`
      ).bind(campaignId, site, id)
    ),
    ...(links?.results ?? []).map(({ id }) =>
      env.DB.prepare('DELETE FROM links WHERE id = ?').bind(id)
    )
  ]
}

/**
 * A campaign (`?1`) nobody would miss: never met and no date for it, nobody
 * signed up, was seated on Kith, has an invite waiting or came as its second GM by one, nothing written or asked there, and not one its GM
 * had on Kith before the site's (`PICKED`). Players
 * the site seated (`via` in their audit row) are not counted, nor is its own link.
 */
const EMPTY = `NOT EXISTS (SELECT 1 FROM sessions WHERE campaign_id = ?1 AND state != 'CANCELLED')
  AND NOT EXISTS (SELECT 1 FROM date_polls WHERE campaign_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM surveys WHERE campaign_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM signups WHERE target_type = 'campaign_forming' AND target_id = ?1 AND state != 'out')
  AND NOT EXISTS (SELECT 1 FROM join_requests WHERE campaign_id = ?1 AND state = 'pending')
  AND NOT EXISTS (SELECT 1 FROM named_invites WHERE campaign_id = ?1 AND declined_at IS NULL)
  AND NOT EXISTS (SELECT 1 FROM played_again p JOIN campaign_members m
    ON m.campaign_id = p.campaign_id AND m.role = 'gm' AND m.user_id IS NOT p.made_by
    WHERE p.campaign_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM wiki_pages WHERE campaign_id = ?1
    AND (changed_at IS NOT NULL OR gm_notes != ''))
  AND NOT ${SAID_SOMETHING}
  AND NOT EXISTS (SELECT 1 FROM suggestions WHERE game_kind = 'campaign' AND game_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM campaign_lines WHERE campaign_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM campaign_conduct WHERE campaign_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM stop_signs WHERE game_kind = 'campaign' AND game_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM audit_log WHERE target_type = 'campaign' AND target_id = ?1
    AND action = '${PICKED}')
  AND NOT EXISTS (SELECT 1 FROM links WHERE target_type = 'campaign' AND target_id = ?1
    ${Object.values(SITE_ORIGINS)
      .map(origin => `AND url NOT LIKE '${origin}/%'`)
      .join(' ')})
  AND NOT EXISTS (SELECT 1 FROM audit_log a JOIN campaign_members m
    ON m.campaign_id = ?1 AND m.role = 'player' AND m.user_id = json_extract(a.detail, '$.userId')
    WHERE a.target_type = 'campaign' AND a.target_id = ?1 AND a.action = 'member.add'
      AND coalesce(json_extract(a.detail, '$.via'), '') != 'site'
      AND json_extract(a.detail, '$.after.merged') IS NULL)`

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
  // Concluding is final, so one that is concluded already is finished off whatever they say.
  if (!conclude && row?.state !== 'CONCLUDED') {
    // By a job, since the site may be slow to say; in one batch with the answer, so a question
    // still up can be answered the other way.
    const d = db(env)
    const gone = await d.query.siteGone.findFirst({
      where: eq(schema.siteGone.campaignId, campaignId)
    })
    const settled = d.delete(schema.siteGone).where(eq(schema.siteGone.campaignId, campaignId))
    // Only the site the question names: one unlinked from another may be played there still.
    if (gone)
      await d.batch([
        rearmStatement(d, [charactersJob(campaignId, gone.site, gone.goneAt)]),
        settled
      ])
    else await settled
    return true
  }
  await concludeNow(env, campaignId, person)
  return true
}

/** Concludes a campaign, with its dates still to come. One that failed partway can be run again. */
export async function concludeNow(
  env: Env,
  campaignId: string,
  actor: PersonId | null
): Promise<void> {
  await transition(env, campaignId, 'CONCLUDED', actor)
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
    ).bind(campaignId, actor),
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
    env.DB.prepare('DELETE FROM site_gone WHERE campaign_id = ?').bind(campaignId)
  ])
}

/**
 * What takes the characters of one deleted at `goneAt` off a campaign its GM keeps: nobody
 * plays them there now, and their site can no longer rename one or say its sheet was made
 * private. Concluded instead, they are its record, so it waits while the GM is still asked.
 * None while the site has another linked to it, and none saved since, there or on Kith.
 */
async function charactersOff(
  env: Env,
  site: Site,
  campaignId: string,
  goneAt: number
): Promise<void> {
  const d = db(env)
  const where = eq(schema.siteGone.campaignId, campaignId)
  if (await d.query.siteGone.findFirst({ where })) throw new NotYet(3600, 'its GM is still asked')
  if ((await copiedOn(env, campaignId)).has(site)) return
  await env.DB.batch(takeCharactersOff(env, site, goneAt, '?4', campaignId))
}

/** A campaign's (`?1`) dates still to come. */
const TO_COME = `campaign_id = ?1 AND starts_at > unixepoch()
  AND state NOT IN ('CANCELLED', 'PLAYED')`

/** The polls still open to move one of those. */
const MOVING = `SELECT id FROM date_polls WHERE status = 'open'
  AND target_session_id IN (SELECT id FROM sessions WHERE ${TO_COME})`
