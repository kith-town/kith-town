/**
 * A campaign's name and its GM live on Kith (Jrvs, Dec 22: Kith.town holds what
 * is the campaign's, a game site what is the game's); a game site shows a copy.
 *
 *  - Changed on the site: it asks here first, through KithGateway
 *    (`POST /v1/site-campaign-changed`) as the campaign's GM, and changes its
 *    copy once Kith has taken it.
 *  - Renamed here (`updateCampaign` notes it in `site_renames`, in the rename's own batch): every site
 *    is told (`tellRenames`, `KithSite.renamed`) and asked again until it answers.
 */
import type { Env } from './env.ts'
import { oneCharacter } from './campaigns/signup-character.ts'
import { ensureUser } from './db/users.ts'
import { mintId } from './db/ids.ts'
import { circleOfCampaign } from './circles/index.ts'
import { updateCampaign } from './campaigns/write.ts'
import { canAct } from './hub/visibility.ts'
import type { PersonId } from './people.ts'
import { settleCampaigns } from './privacy/switch-off.ts'
import { myCampaigns } from './circles/own.ts'
import { SITE_CAMPAIGN_ID_LIMIT, SITE_NAME_LIMIT } from './site-limits.ts'
import { linkedElsewhere } from './site-gone.ts'
import { copiedOn, NEXT_NUMBER } from './site-links.ts'
import { kithPersonOf } from './site-names.ts'
import { KITH_ID, SITE_IDS, SITES, type Site, withTimeout } from './sites.ts'

/** What a site changes: its own campaign, the Kith one it is linked to when it is, and what is new. */
export interface SiteChange {
  readonly siteCampaignId: string
  readonly campaignId?: string
  readonly name?: string
  /** Who runs it from now on, as the site names them. */
  readonly gm?: string
}

/**
 * `none`: Kith has no campaign of the asker's for it, so the site's change is the site's alone.
 * With a new GM, nothing was changed when it is `unknown-gm` (Kith can't name them, or
 * they switched their account off), `elsewhere` (it is another game site's too, which
 * would still have the old GM) or `later` (that site can't say just now, or it was handed
 * on by another ask meanwhile: a name sent too may then be taken, and the sites are told it).
 */
export type SiteChangeAnswer = {
  outcome: 'changed' | 'none' | 'unknown-gm' | 'elsewhere' | 'later'
}

const PERSON = /^(?:\d{17,20}|account:[A-Za-z0-9_-]{1,64})$/

/** A request body read as a change, or why it isn't one. */
export function siteChangeInput(body: unknown): SiteChange | string {
  const ask = (body ?? {}) as { [K in keyof SiteChange]?: unknown }
  const { siteCampaignId, campaignId, gm } = ask
  if (
    typeof siteCampaignId !== 'string' ||
    siteCampaignId === '' ||
    siteCampaignId.length > SITE_CAMPAIGN_ID_LIMIT
  )
    return `siteCampaignId is the site’s own id for the campaign, 1 to ${SITE_CAMPAIGN_ID_LIMIT} characters.`
  if (campaignId !== undefined && (typeof campaignId !== 'string' || !KITH_ID.test(campaignId)))
    return "campaignId is Kith.town's id for the campaign."
  if (gm !== undefined && (typeof gm !== 'string' || !PERSON.test(gm)))
    return 'gm is a Discord id or a Kith.town account.'
  const name = typeof ask.name === 'string' ? ask.name.trim() : undefined
  if (ask.name !== undefined && (!name || name.length > SITE_NAME_LIMIT))
    return `name is the campaign’s name, 1 to ${SITE_NAME_LIMIT} characters.`
  return {
    siteCampaignId,
    ...(campaignId === undefined ? {} : { campaignId }),
    ...(name === undefined ? {} : { name }),
    ...(gm === undefined ? {} : { gm })
  }
}

/** Take a change `asker` made to a campaign of theirs on `site`. */
export async function siteCampaignChanged(
  env: Env,
  site: Site,
  asker: PersonId,
  change: SiteChange
): Promise<SiteChangeAnswer> {
  // The one it is linked to, else the one made for it.
  const id = change.campaignId ?? (await standsFor(env, site, change.siteCampaignId))
  if (id === undefined) return { outcome: 'none' }
  const stands = await env.DB.prepare(
    'SELECT site, state, gm_user_id, uncovered_at FROM site_backports WHERE campaign_id = ?'
  )
    .bind(id)
    .first<{ site: Site; state: string; gm_user_id: string; uncovered_at: number | null }>()
  // Hidden until its GM signs in (`src/backport.ts`): nobody is on it yet, so whose it is is
  // the row's to say. Shown, the roster is, which a GM taken off on Kith is no longer on.
  const hidden = stands?.uncovered_at === null
  const runs = async (who: PersonId) =>
    hidden
      ? stands?.gm_user_id === who
      : canAct(env, who, { circleId: await circleOfCampaign(env, id), campaignId: id })
  if (!(await runs(asker))) return { outcome: 'none' }
  const exists = await env.DB.prepare('SELECT 1 FROM campaigns WHERE id = ?').bind(id).first()
  if (exists === null) return { outcome: 'none' }
  // One of a campaign made from the site may never have been on Kith.
  const viewer = await ensureUser(env, asker)

  // Settled before anything is changed, so a GM who can't take it changes nothing.
  const gm = change.gm === undefined ? undefined : await personFor(env, change.gm)
  if (gm === null) return { outcome: 'unknown-gm' }
  // First, so one that can't be taken changes nothing. The sites are told it whatever comes after.
  const rename = async () => {
    if (change.name !== undefined) await updateCampaign(env, id, { name: change.name }, viewer)
  }
  if (gm === undefined || gm === viewer) await rename()
  else {
    // Settled below: handed on or shown by another meanwhile, this one changes nothing.
    const answer = await handOver(env, site, id, viewer, gm, { hidden, before: rename })
    if (answer.outcome !== 'changed') return answer
  }
  return { outcome: 'changed' }
}

/**
 * Hand a campaign `viewer` runs to `gm`. Not one another site keeps by itself, which would still
 * have the old GM: one that keeps a copy of Kith's (`site_links`) has the new one with it.
 */
export async function handOver(
  env: Env,
  site: Site,
  id: string,
  viewer: PersonId,
  gm: PersonId,
  {
    hidden = false,
    before
  }: {
    /** Seen by nobody yet, so whose it is is its `site_backports` row's to say. */
    hidden?: boolean
    /** Done once it is sure to be theirs to hand on. */
    before?: () => Promise<void>
  } = {}
): Promise<SiteChangeAnswer> {
  // Whose it is as this is decided: handed on or shown by another meanwhile, this one changes nothing.
  const held = await holding(env, id)
  const stands = await env.DB.prepare(
    'SELECT site, state FROM site_backports WHERE campaign_id = ?'
  )
    .bind(id)
    .first<{ site: Site; state: string }>()
  if (
    !hidden &&
    !(await canAct(env, viewer, { circleId: await circleOfCampaign(env, id), campaignId: id }))
  )
    return { outcome: 'none' }
  // Still to be linked there, the other site would be asked as a GM it doesn't have.
  if (stands?.state === 'waiting' && stands.site !== site) return { outcome: 'elsewhere' }
  const elsewhere = hidden
    ? 'no'
    : await linkedElsewhere(env, site, id, viewer, await copiedOn(env, id))
  if (elsewhere !== 'no') return { outcome: elsewhere === 'yes' ? 'elsewhere' : 'later' }
  await before?.()
  if (!(await handTo(env, site, id, gm, viewer, hidden, held))) return { outcome: 'later' }
  // One whose old GM switched their account off is on again under the new one.
  await settleCampaigns(env).catch((error: unknown) =>
    console.error('settling a campaign handed on failed: the hourly run does it', id, error)
  )
  return { outcome: 'changed' }
}

/** The Kith campaign made for a site's own and still to be linked: once settled, the site says which it is linked to, if any. */
async function standsFor(env: Env, site: Site, siteCampaignId: string) {
  const row = await env.DB.prepare(
    "SELECT campaign_id FROM site_backports WHERE site = ? AND site_campaign_id = ? AND state = 'waiting'"
  )
    .bind(site, siteCampaignId)
    .first<{ campaign_id: string }>()
  return row?.campaign_id
}

/** Who a site names, with a row on Kith; null for one with none to make (an email not confirmed), or switched off. */
async function personFor(env: Env, name: string): Promise<PersonId | null> {
  const person = await kithPersonOf(env, name)
  if (person === null) return null
  const id = await ensureUser(env, person)
  const row = await env.DB.prepare('SELECT 1 FROM users WHERE discord_id = ? AND off_at IS NULL')
    .bind(id)
    .first()
  return row === null ? null : id
}

/** Everything that says whose a campaign is, as one string: `?1` is its id. */
const HOLDING = `json_array(
  (SELECT circle_id FROM campaigns WHERE id = ?1),
  (SELECT json_group_array(user_id) FROM (SELECT user_id FROM campaign_members
    WHERE campaign_id = ?1 AND role = 'gm' ORDER BY user_id)),
  (SELECT json_array(gm_user_id, uncovered_at) FROM site_backports WHERE campaign_id = ?1))`

const holding = async (env: Env, id: string): Promise<string> =>
  (await env.DB.prepare(`SELECT ${HOLDING} AS held`).bind(id).first<string>('held')) ?? ''

/**
 * The campaign's new GM, and the one before them a player of it, all in one
 * batch: every statement waits on the first, which is written only while
 * whose it is is still as `held` had it. False when it no longer was.
 */
async function handTo(
  env: Env,
  site: Site,
  id: string,
  gm: PersonId,
  before: PersonId,
  hidden: boolean,
  held: string
): Promise<boolean> {
  const handed = crypto.randomUUID()
  const ours = `EXISTS (SELECT 1 FROM audit_log WHERE id = '${handed}')`
  const move = await intoTheirCircle(env, site, id, gm, before, ours)
  const seat = (who: PersonId, role: 'gm' | 'player') =>
    env.DB.prepare(
      `INSERT INTO campaign_members (campaign_id, user_id, role) SELECT ?1, ?2, ?3 WHERE ${ours}
       ON CONFLICT DO UPDATE SET role = excluded.role, ghost = iif(excluded.role = 'gm', 0, ghost)`
    ).bind(id, who, role)
  const [first] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail)
       SELECT ?2, ?3, 'campaign.hand-over', 'campaign', ?1, json_object('site', ?4, 'userId', ?5)
       WHERE ${HOLDING} = ?6
         AND ?7 = EXISTS (SELECT 1 FROM site_backports
           WHERE campaign_id = ?1 AND uncovered_at IS NULL AND gm_user_id = ?3)`
    ).bind(id, handed, before, site, gm, held, hidden ? 1 : 0),
    // Held as a try holds it: asked to link it before it has its new GM too, the site would
    // refuse for good. The next sweep after that asks as the new GM.
    env.DB.prepare(
      `UPDATE site_backports SET gm_user_id = ?2,
         claimed_at = CASE WHEN state = 'waiting' THEN unixepoch() ELSE claimed_at END
       WHERE campaign_id = ?1 AND ${ours}`
    ).bind(id, gm),
    // Its copy on every game site names them from now on (`src/campaign-copy.ts`).
    env.DB.prepare(
      `UPDATE site_links SET gm_user_id = ?2, number = max(number + 1, ${NEXT_NUMBER})
       WHERE campaign_id = ?1 AND ${ours}`
    ).bind(id, gm),
    ...(hidden ? [] : [seat(gm, 'gm'), seat(before, 'player'), ...oneCharacter(env, before, id)]),
    ...move
  ])
  return first?.meta.changes === 1
}

/**
 * Out of the old GM's own "My campaigns" circle and into the new one's: a
 * circle's owner runs everything in it. A campaign in any other circle stays,
 * and is still that circle's GM's to run. It keeps the clock and reminders it goes
 * by, in a circle of its own where the one they have is set otherwise, and its game.
 */
async function intoTheirCircle(
  env: Env,
  site: Site,
  id: string,
  gm: PersonId,
  before: PersonId,
  /** What each statement waits on. */
  ours: string
): Promise<D1PreparedStatement[]> {
  const own = `ci.owner_user_id = ?1 AND ci.guild_id IS NULL AND ci.staging = 0
    AND ci.name IN ('My campaigns', 'My tables') AND ci.slug LIKE 'tables-%'`
  const settings = `(SELECT json_group_array(json_array(key, value)) FROM (
    SELECT key, value FROM circle_settings
    WHERE circle_id = ci.id AND key NOT LIKE 'discord.%' ORDER BY key))`
  const from = await env.DB.prepare(
    `SELECT ci.id, c.game_id AS game, ${settings} AS settings
     FROM campaigns c JOIN circles ci ON ci.id = c.circle_id WHERE c.id = ?2 AND ${own}`
  )
    .bind(before, id)
    .first<{ id: string; game: string | null; settings: string }>()
  if (from === null) return []
  // The one theirs from now on go in is made first, so it never takes the old GM's settings.
  await myCampaigns(env, gm, site)
  const fits = await env.DB.prepare(
    `SELECT ci.id FROM circles ci WHERE ${own} AND ${settings} = ?2 ORDER BY ci.created_at, ci.id`
  )
    .bind(gm, from.settings)
    .first<{ id: string }>()
  const to = fits?.id ?? mintId()
  // A game is its circle's, so the campaign takes a copy, or theirs of that name.
  const theirGame =
    from.game === null
      ? null
      : await env.DB.prepare(
          `SELECT t.id FROM games t JOIN games g ON g.name = t.name AND g.staging = t.staging
           WHERE t.circle_id = ?1 AND g.id = ?2 ORDER BY t.created_at, t.id`
        )
          .bind(to, from.game)
          .first<{ id: string }>()
  const game = from.game === null ? null : (theirGame?.id ?? mintId())
  const run = (sql: string) => env.DB.prepare(sql).bind(id, to)
  return [
    ...(fits
      ? []
      : [
          env.DB.prepare(
            `INSERT INTO circles (id, name, slug, owner_user_id, created_at)
             SELECT ?1, 'My campaigns', 'tables-' || ?1, ?2, unixepoch() + 1 WHERE ${ours}`
          ).bind(to, gm),
          env.DB.prepare(
            `INSERT INTO circle_settings (circle_id, key, value)
             SELECT ?2, key, value FROM circle_settings
             WHERE circle_id = ?1 AND key NOT LIKE 'discord.%' AND ${ours}`
          ).bind(from.id, to),
          env.DB.prepare(
            `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail)
             SELECT ?, NULL, 'circle.create', 'circle', ?, json_object('name', 'My campaigns', 'site', ?)
             WHERE ${ours}`
          ).bind(crypto.randomUUID(), to, site)
        ]),
    ...(game === null || theirGame
      ? []
      : [
          env.DB.prepare(
            `INSERT INTO games (id, circle_id, name, min_players, max_players,
               default_duration_minutes, category, summary, cover_url, staging)
             SELECT ?1, ?2, name, min_players, max_players,
               default_duration_minutes, category, summary, cover_url, staging
             FROM games WHERE id = ?3 AND ${ours}`
          ).bind(game, to, from.game)
        ]),
    env.DB.prepare(
      `UPDATE campaigns SET circle_id = ?2, game_id = ?3, updated_at = unixepoch()
       WHERE id = ?1 AND ${ours}`
    ).bind(id, to, game),
    run(`UPDATE words SET circle_id = ?2 WHERE collection = 'games' AND slug = ?1 AND ${ours}`),
    run(`UPDATE surveys SET circle_id = ?2 WHERE campaign_id = ?1 AND ${ours}`),
    env.DB.prepare(
      `UPDATE date_polls SET circle_id = ?2, game_id = iif(game_id = ?4, ?3, game_id)
       WHERE campaign_id = ?1 AND ${ours}`
    ).bind(id, to, game, from.game),
    env.DB.prepare(
      `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail)
       SELECT ?, NULL, 'campaign.move', 'campaign', ?, json_object('before', ?, 'after', ?) WHERE ${ours}`
    ).bind(crypto.randomUUID(), id, from.id, to)
  ]
}

/** How long before a site that didn't answer is asked again. */
const RETRY_SECONDS = 600
/** How many renames one run tells a site of. */
const BATCH = 10

/** Tell each site the campaigns renamed since: a site away, or not taking this yet, is asked again. */
export async function tellRenames(env: Env, now: Date): Promise<void> {
  const seconds = Math.floor(now.getTime() / 1000)
  // One gone since is nobody's to be told of, and another may take its id.
  // Nor is one the site keeps a copy of told of this way (`src/campaign-copy.ts`).
  await env.DB.prepare(
    `DELETE FROM site_renames WHERE campaign_id NOT IN (SELECT id FROM campaigns)
       OR EXISTS (SELECT 1 FROM site_links l
         WHERE l.campaign_id = site_renames.campaign_id AND l.site = site_renames.site)`
  ).run()
  await Promise.all(
    SITE_IDS.map(async site => {
      const binding = SITES[site].binding(env)
      if (binding === undefined) return
      const { results } = await env.DB.prepare(
        `UPDATE site_renames SET tried_at = ?2 WHERE rowid IN (
           SELECT r.rowid FROM site_renames r WHERE r.site = ?1 AND r.tried_at <= ?3
             -- Not linked there yet: the site would take it for no campaign of its own.
             AND NOT EXISTS (SELECT 1 FROM site_backports b WHERE b.campaign_id = r.campaign_id
               AND b.site = r.site AND b.state = 'waiting') LIMIT ?4)
         RETURNING campaign_id, name`
      )
        .bind(site, seconds, seconds - RETRY_SECONDS, BATCH)
        .all<{ campaign_id: string; name: string }>()
      await Promise.all(
        results.map(async ({ campaign_id: id, name }) => {
          try {
            const answer = await withTimeout(binding.renamed({ kithCampaignId: id, name }))
            if (answer?.ok !== true) throw new Error('not taken')
          } catch (error) {
            console.error(`${site} not told a campaign’s new name`, id, error)
            return
          }
          // Renamed again meanwhile, that name is still to be told.
          await env.DB.batch([
            env.DB.prepare(
              'DELETE FROM site_renames WHERE campaign_id = ? AND site = ? AND name = ?'
            ).bind(id, site, name),
            env.DB.prepare(
              'UPDATE site_renames SET tried_at = 0 WHERE campaign_id = ? AND site = ?'
            ).bind(id, site)
          ])
        })
      )
    })
  )
}
