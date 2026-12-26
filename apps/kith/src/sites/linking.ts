/**
 * Linking a campaign to a game site that keeps copies of Kith's (`src/sites/copies.ts`): the site
 * says what it has (`KithSite.link`, or `site` with `POST /v1/site-campaigns`), whoever plays
 * there and not here gets a seat here, once, and from then on the site has what Kith has.
 * Nobody is taken off, and the players are sent nothing: they play in it already.
 */
import type { z } from '@hono/zod-openapi'
import { SiteLinkAnswer, type SiteCampaignStart } from '../api/v1/site-contract.ts'
import { fillSeats } from '../campaigns/fill-seats.ts'
import { lastSeatChange } from '../campaigns/seat-record.ts'
import { eq } from 'drizzle-orm'
import { gameWordsOf, putGameWords } from '../cms/game-words.ts'
import { db, schema } from '../db/index.ts'
import { ensureUser } from '../db/users.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { asPerson } from './copies.ts'
import { takeCharactersOff } from './characters.ts'
import { linkBetween, NEXT_NUMBER } from './links.ts'
import { kithPersonOf } from './names.ts'
import { SITES, type Site } from './index.ts'

/** What a site has of a campaign as it is linked. */
export type SiteSide = NonNullable<z.infer<typeof SiteCampaignStart>['site']>
type Answered = Extract<z.infer<typeof SiteLinkAnswer>, { ok: true }>

/**
 * Ask a site to link its campaign, or make one: what it has of it, or why not in words.
 * Throws when it can't be reached or makes no sense.
 */
export async function askLink(
  env: Env,
  site: Site,
  ask: { campaignId: string; siteCampaignId?: string; name: string; gm: PersonId }
): Promise<Answered | { ok: false; refusal: string }> {
  const binding = SITES[site].binding(env)
  if (binding?.link === undefined) throw new Error(`${site} links no campaigns`)
  const { campaignId, siteCampaignId, name, gm } = ask
  const answer: unknown = await binding.link({
    kithCampaignId: campaignId,
    ...(siteCampaignId === undefined ? {} : { siteCampaignId }),
    name,
    gm: await asPerson(env, gm)
  })
  const read = SiteLinkAnswer.safeParse(answer)
  if (!read.success) throw new Error(`${site} answered nothing Kith.town can keep`)
  return read.data
}

/**
 * The link kept, and what the site had merged into the campaign, all in one batch. Told twice,
 * it is one link, and nothing is merged again: whoever has left since stays gone.
 */
export async function makeLink(
  env: Env,
  made: {
    campaignId: string
    site: Site
    siteCampaignId: string
    gm: PersonId
    /** What the site calls it, kept in its history. */
    siteName: string | undefined
    side: Omit<SiteSide, 'url'>
  },
  /** What else is kept with it, or not at all. */
  also: D1PreparedStatement[] = []
): Promise<void> {
  const { campaignId, site, siteCampaignId, gm, siteName, side } = made
  const players = JSON.stringify(await playersToSeat(env, campaignId, gm, side.players))
  const before = await linkBetween(env, site, campaignId)
  const id = crypto.randomUUID()
  const fresh = 'EXISTS (SELECT 1 FROM site_links WHERE id = ?2)'
  const run = (sql: string, ...more: (string | number | null)[]) =>
    env.DB.prepare(sql).bind(campaignId, ...more)
  await env.DB.batch([
    // Either of them may have been linked to another, whose characters are no longer the site's to say.
    ...takeCharactersOff(
      env,
      site,
      Math.floor(Date.now() / 1000),
      `SELECT campaign_id FROM site_links
       WHERE site = ?1 AND site_campaign_id = ?4 AND campaign_id != ?5`,
      siteCampaignId,
      campaignId
    ),
    run(
      `DELETE FROM site_links WHERE site = ?2
         AND (campaign_id = ?1) != (site_campaign_id = ?3)`,
      site,
      siteCampaignId
    ),
    run(
      `INSERT INTO site_links (id, campaign_id, site, site_campaign_id, gm_user_id, takes, number)
       SELECT ?2, id, ?3, ?4, ?5, ?6, ${NEXT_NUMBER} FROM campaigns WHERE id = ?1
       ON CONFLICT (campaign_id, site) DO UPDATE SET takes = excluded.takes`,
      id,
      site,
      siteCampaignId,
      gm,
      side.takes
    ),
    run(
      `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail)
       SELECT lower(hex(randomblob(16))), NULL, 'campaign.link', 'campaign', ?1,
         json_object('site', ?3, 'siteCampaignId', ?4, 'siteName', ?5) WHERE ${fresh}`,
      id,
      site,
      siteCampaignId,
      siteName ?? null
    ),
    // `via` as when the site's own invite seats somebody (`src/sites/gone.ts`).
    run(
      `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail)
       SELECT lower(hex(randomblob(16))), NULL, 'member.add', 'campaign', ?1,
         json_object('userId', u.discord_id, 'before', NULL,
           'after', json_object('role', 'player'), 'via', 'site')
       FROM json_each(?3) p JOIN users u ON u.discord_id = p.value
       WHERE ${fresh} AND NOT EXISTS (SELECT 1 FROM campaign_members m
         WHERE m.campaign_id = ?1 AND m.user_id = u.discord_id)`,
      id,
      players
    ),
    run(
      `INSERT INTO campaign_members (campaign_id, user_id, role)
       SELECT ?1, u.discord_id, 'player' FROM json_each(?3) p JOIN users u ON u.discord_id = p.value
       WHERE ${fresh} ON CONFLICT DO NOTHING`,
      id,
      players
    ),
    ...also
  ])
  // Newly linked: its game is known, so its GM needn't say. Never again, or one they cleared comes back.
  if (!before) await nameGameOf(env, campaignId, site, gm)
  // Linked before, with room for fewer.
  if (before && before.takes !== null && (side.takes === null || side.takes > before.takes))
    await fillSeats(env, campaignId)
}

/** The site's game, as the system of a campaign that names none. */
async function nameGameOf(env: Env, campaignId: string, site: Site, gm: PersonId): Promise<void> {
  const campaign = await db(env)
    .select()
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .get()
  if (!campaign) return
  try {
    if ((await gameWordsOf(env, campaign)).system === null)
      await putGameWords(env, campaign, { system: SITES[site].game }, gm)
  } catch (error) {
    // Linked all the same: a name its GM can type.
    console.error(`${site}’s game not named`, campaignId, error)
  }
}

/**
 * Who of the site's players to seat here. Not one last taken off here, or who left: the site
 * was away and has not heard. Nor one signed up In, who has a seat.
 */
async function playersToSeat(
  env: Env,
  campaignId: string,
  gm: PersonId,
  players: SiteSide['players']
): Promise<PersonId[]> {
  const found = await Promise.all(
    players.map(async player => {
      const named = await kithPersonOf(env, player.person)
      if (named === null) return []
      const person = await ensureUser(env, named)
      if (person === gm) return []
      if ((await lastSeatChange(env, campaignId, person))?.action === 'member.remove') return []
      const signup = await env.DB.prepare(
        `SELECT 1 FROM signups WHERE target_type = 'campaign_forming' AND target_id = ?
           AND user_id = ? AND state = 'in'`
      )
        .bind(campaignId, person)
        .first()
      if (signup !== null) return []
      // Somebody Kith knows only by their Discord id has no name here to be seen by.
      if (player.name?.trim())
        await env.DB.prepare(
          `UPDATE users SET global_name = ?2
           WHERE discord_id = ?1 AND global_name IS NULL AND username IS NULL`
        )
          .bind(person, player.name.trim())
          .run()
      return [person]
    })
  )
  return [...new Set(found.flat())]
}
