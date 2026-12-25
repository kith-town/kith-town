/**
 * The copy of a campaign each game site it is linked to keeps (`site_links`): its name, GM,
 * players, invite, channel and whether it shows are Kith's, sent whole with a number that
 * rises with every change (triggers, `drizzle/0078_site_links.sql`). A site takes a copy with
 * a higher number than it has and lets any other go, so one that comes late, twice or out of
 * order does no harm, and a site that was away needs only the newest.
 *
 * One sender (`sendCopies`), run after a write's own answer and by the clock each minute, for
 * every way a campaign can change. What a site asks to change is `src/site-asks.ts`; how the
 * two come to be linked, `src/site-linking.ts`.
 */
import { fillSeats } from './campaigns/fill-seats.ts'
import { eq, sql } from 'drizzle-orm'
import { inviteOf, takesInvites } from './campaigns/invites.ts'
import { db, schema } from './db/index.ts'
import { FIRST_CIRCLE_ID } from './db/schema.ts'
import type { Env } from './env.ts'
import { avatarUrl } from './hub/people.ts'
import { rearm } from './jobs/arm.ts'
import type { PersonId } from './people.ts'
import { takeCharactersOff } from './site-characters.ts'
import { letGoJob } from './site-gone.ts'
import { NEXT_NUMBER } from './site-links.ts'
import { siteNamesOf } from './site-names.ts'
import { type KithSiteBinding, SITE_IDS, SITES, type Site, withTimeout } from './sites.ts'

/** As the contract has it (`src/api/v1/site-contract.ts`). */
export type CampaignCopy = Parameters<NonNullable<KithSiteBinding['campaign']>>[0]
type CampaignPerson = CampaignCopy['gm']

/** Somebody as a site is told of them. */
export async function asPerson(env: Env, person: PersonId): Promise<CampaignPerson> {
  const [names, user] = await Promise.all([
    siteNamesOf(env, person),
    db(env)
      .select({
        username: schema.users.username,
        globalName: schema.users.globalName,
        avatar: schema.users.avatar,
        discordId: schema.users.discordId
      })
      .from(schema.users)
      .where(eq(schema.users.id, person))
      .get()
  ])
  return {
    person,
    ...names,
    ...(user?.username ? { username: user.username } : {}),
    name: user?.globalName ?? user?.username ?? '',
    avatarUrl: avatarUrl(user?.discordId ?? null, user?.avatar ?? null)
  }
}

/**
 * Who a copy names as the campaign's GM, of the many Kith lets run one: `before` while they
 * still do, so it never changes by itself; else whoever has run it longest and has an account
 * that's on; else, with nobody left on it who runs it, its circle's owner.
 */
export async function gmFor(
  env: Env,
  campaignId: string,
  before: PersonId | null
): Promise<PersonId | null> {
  const { results } = await env.DB.prepare(
    `SELECT m.user_id AS id, u.off_at IS NULL AND coalesce(u.bot, 0) = 0 AS answers
     FROM campaign_members m JOIN users u ON u.discord_id = m.user_id
     WHERE m.campaign_id = ?1 AND m.role = 'gm'
     ORDER BY m.user_id = ?2 DESC, answers DESC, m.joined_at, m.rowid`
  )
    .bind(campaignId, before)
    .all<{ id: PersonId }>()
  if (results[0]) return results[0].id
  const owner = await env.DB.prepare(
    `SELECT ci.owner_user_id AS id FROM campaigns c JOIN circles ci ON ci.id = coalesce(c.circle_id, ?2)
     JOIN users u ON u.discord_id = ci.owner_user_id WHERE c.id = ?1`
  )
    .bind(campaignId, FIRST_CIRCLE_ID)
    .first<{ id: PersonId }>()
  return owner?.id ?? null
}

const STATE = {
  FORMING: 'forming',
  RUNNING: 'running',
  HIATUS: 'running',
  CONCLUDED: 'ended'
} as const

/**
 * The newest copy for a link, or null when there is none to make: the link is gone, or nobody
 * runs the campaign. Its number is read before the rest, so a change made meanwhile has a
 * higher one, and is sent after it.
 */
export async function copyFor(env: Env, linkId: string): Promise<CampaignCopy | null> {
  const d = db(env)
  const { campaigns, circles, siteLinks } = schema
  // First, since making one raises the number.
  const invite = await inviteFor(env, linkId)
  const row = await d
    .select({ link: siteLinks, campaign: campaigns, guildId: circles.guildId })
    .from(siteLinks)
    .innerJoin(campaigns, eq(campaigns.id, siteLinks.campaignId))
    .leftJoin(circles, sql`${circles.id} = coalesce(${campaigns.circleId}, ${FIRST_CIRCLE_ID})`)
    .where(eq(siteLinks.id, linkId))
    .get()
  if (!row) return null
  const { link, campaign, guildId } = row
  const gm = await gmFor(env, campaign.id, link.gmUserId)
  if (gm === null) {
    console.error('a campaign linked to a game site has nobody who runs it', campaign.id)
    return null
  }
  if (gm !== link.gmUserId)
    await d.update(siteLinks).set({ gmUserId: gm }).where(eq(siteLinks.id, linkId))
  const players = await playersOf(env, campaign.id, gm)
  return {
    link: link.id,
    number: link.number,
    campaignId: campaign.id,
    siteCampaignId: link.siteCampaignId,
    name: campaign.name,
    state: STATE[campaign.state],
    shown: campaign.offAt === null,
    gm: await asPerson(env, gm),
    players: await Promise.all(players.map(id => asPerson(env, id))),
    invite,
    channel:
      campaign.discordChannelId && guildId
        ? { guildId, channelId: campaign.discordChannelId }
        : null
  }
}

/** The campaign's one invite, made on the first ask; none for one that has ended or takes none. */
async function inviteFor(env: Env, linkId: string): Promise<string | null> {
  const { campaigns, siteLinks } = schema
  const row = await db(env)
    .select({ campaign: campaigns, gm: siteLinks.gmUserId })
    .from(siteLinks)
    .innerJoin(campaigns, eq(campaigns.id, siteLinks.campaignId))
    .where(eq(siteLinks.id, linkId))
    .get()
  if (!row || row.campaign.state === 'CONCLUDED' || !(await takesInvites(env, row.campaign)))
    return null
  return inviteOf(env, row.campaign.id, row.gm)
}

/**
 * Who plays: its roster but for ghosts, whoever is signed up In while it forms, and anybody
 * who runs it beside `gm`, since a site has one GM.
 */
async function playersOf(env: Env, campaignId: string, gm: PersonId): Promise<PersonId[]> {
  const { results } = await env.DB.prepare(
    `SELECT id FROM (
       SELECT user_id AS id, joined_at AS at, 0 AS queue FROM campaign_members
         WHERE campaign_id = ?1 AND ghost = 0
       UNION ALL
       SELECT s.user_id, s.created_at, s.position FROM signups s
         JOIN campaigns c ON c.id = s.target_id AND c.state = 'FORMING'
         WHERE s.target_type = 'campaign_forming' AND s.target_id = ?1 AND s.state = 'in'
           AND NOT EXISTS (SELECT 1 FROM campaign_members m
             WHERE m.campaign_id = ?1 AND m.user_id = s.user_id)
     ) WHERE id != ?2 ORDER BY at, queue, id`
  )
    .bind(campaignId, gm)
    .all<{ id: PersonId }>()
  return results.map(({ id }) => id)
}

/** How long a site that didn't take a copy is left before it is sent one again: a minute, doubling to ten. */
const AGAIN = 'min(600, 30 << min(fails, 5))'
/** How many copies one run sends. */
const BATCH = 20

/**
 * Send every site the campaigns that changed since the copy it has. A change is sent at once,
 * whatever came of the last send; the same one again, once a site away has had time to come back.
 */
export async function sendCopies(env: Env, now: Date = new Date()): Promise<void> {
  const sites = SITE_IDS.filter(site => SITES[site].binding(env) !== undefined)
  if (sites.length === 0) return
  const at = Math.floor(now.getTime() / 1000)
  // Taken up by one run at a time: the clock's and a write's at once send it once.
  const due = await env.DB.prepare(
    `UPDATE site_links SET tried = number, tried_at = ?1, fails = fails + 1 WHERE id IN (
       SELECT id FROM site_links WHERE number > confirmed AND site IN (SELECT value FROM json_each(?2))
         AND (number > tried OR tried_at + ${AGAIN} <= ?1)
       ORDER BY tried_at LIMIT ?3)
     RETURNING id, site`
  )
    .bind(at, JSON.stringify(sites), BATCH)
    .all<{ id: string; site: Site }>()
  await Promise.all(due.results.map(({ id, site }) => send(env, site, id)))
}

/** {@link sendCopies} once a request is answered: what it doesn't send, the clock does. */
export function sendCopiesAfter(env: Env, waitUntil: (work: Promise<unknown>) => void): void {
  waitUntil(
    sendCopies(env).catch((error: unknown) => console.error('campaign copies not sent', error))
  )
}

/** One link's newest copy to its site. Never throws: what the site didn't take is sent again. */
async function send(env: Env, site: Site, linkId: string): Promise<void> {
  const binding = SITES[site].binding(env)
  let campaignId: string | undefined
  try {
    const copy = await copyFor(env, linkId)
    if (copy === null || binding === undefined) return
    campaignId = copy.campaignId
    if (binding.campaign === undefined) throw new Error('takes no copies')
    const answer: unknown = await withTimeout(binding.campaign(copy))
    const { number, gone } = (answer ?? {}) as { number?: unknown; gone?: unknown }
    if (gone === true) return await unlinked(env, site, linkId, campaignId)
    if (typeof number !== 'number' || number < copy.number) throw new Error('not taken')
    await confirm(env, linkId, number)
  } catch (error) {
    console.error(`${site} not sent a campaign as it is`, campaignId ?? linkId, error)
  }
}

/**
 * The site has `number` now. Higher than any Kith gave, this database was put back since: the
 * next copy goes past it, so the site takes it.
 */
export async function confirm(env: Env, linkId: string, number: number): Promise<void> {
  await env.DB.prepare(
    `UPDATE site_links SET fails = 0,
       confirmed = max(confirmed, min(?2, number)),
       number = iif(?2 > number, max(?2 + 1, ${NEXT_NUMBER}), number)
     WHERE id = ?1`
  )
    .bind(linkId, number)
    .run()
}

/** The site's campaign is gone without Kith hearing: no longer linked, and its page no longer one of Kith's. */
async function unlinked(env: Env, site: Site, linkId: string, campaignId: string): Promise<void> {
  console.error(`${site} has no campaign for this one any more`, campaignId)
  await env.DB.batch([
    env.DB.prepare('DELETE FROM site_links WHERE id = ?').bind(linkId),
    ...takeCharactersOff(env, site, Math.floor(Date.now() / 1000), '?4', campaignId)
  ])
  await rearm(db(env), [letGoJob(campaignId, site)])
  await fillSeats(env, campaignId)
}
