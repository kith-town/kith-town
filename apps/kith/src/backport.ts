/**
 * The game sites' campaigns brought onto Kith (Jrvs, 2026-12-15: every
 * campaign made on salvageunion.io or Duality.town before Kith joined them,
 * in its GM's own circle, linked to the campaign there, no data lost).
 *
 * The back-port run (by hand, once) makes, for every such
 * campaign, a table in its GM's own circle and a `site_backports` row saying
 * which campaign on which site it stands for, and nothing else (no words,
 * links or pages: a table nobody saw holds nothing but its row, which is
 * what lets Delete permanently take it whole). Nothing is linked then, and
 * the table is organisers-only: a GM who has never used Kith has tables
 * nobody else sees until they sign in, when they are shown to members and
 * the GM runs them, before any site is asked.
 *
 * Once they have signed in (Jrvs, card 2026-12-16: "hidden until they sign
 * in"), `bringOnto` asks each site to link its campaign to the table
 * (`KithSite.adopt`) and keeps the answer: linked, the site's page becomes one
 * of the table's links and the GM its GM; refused (they ended it there, or
 * linked it elsewhere), the table stays theirs here, unlinked, and the reason
 * is kept. Linked, the players already at the table get their seats on the
 * site (`campaign.place` jobs, armed as the link settles, which ask again while
 * the site is away): they never follow an invite again. A site away before then
 * leaves the row waiting for the next try: on their next sign-in, or the hourly
 * sweep.
 */
import type { KithPersonInput } from '@kithtown/worker/kith'
import { discordOf } from './db/users.ts'
import type { PersonId } from './people.ts'
import { and, asc, eq, isNull, lt, ne, or, sql } from 'drizzle-orm'
import { db, schema } from './db/index.ts'
import { httpsUrl } from './hub/knowledge.ts'
import { followOnto, PICKED } from './site-arrival.ts'
import { SITE_NAME_LIMIT } from './site-limits.ts'
import { askLink, makeLink, type SiteSide, sweepLinks } from './site-linking.ts'
import type { Env } from './env.ts'
import { personOfSignIn, signInAccountOf } from './console/session.ts'
import { isOff } from './privacy/switch-off.ts'
import { siteNamesOf } from './site-names.ts'
import {
  type AdoptInput,
  isHttps,
  KITH_ID,
  type KithSiteBinding,
  SITES,
  type Site,
  SiteTimeout,
  withTimeout
} from './sites.ts'

/** How long a try holds its rows before another may take them up: a call cut off lets go. */
const CLAIM_SECONDS = 10 * 60

/**
 * How long one sign-in or sweep goes on asking: a site away (each ask may
 * wait out the sites' timeout) never holds up the clock's other work. What it
 * did not reach waits for the next.
 */
const BUDGET_MS = 30_000

/** The longest one ask waits, as the sites' other calls (`src/sites.ts`). */
const SITE_ASK_MS = 15_000

/**
 * A sign-in's share: its work runs after the answer, which Workers cut off near
 * 30s. A site that links a campaign reads it back from here several times first,
 * and 10s was too short for a GM far from the database.
 */
export const SIGN_IN_BUDGET_MS = 20_000

/** The site's own name for its campaign, as `KithSite.adopt` takes it. */
function adoptInput(
  site: Site,
  names: KithPersonInput,
  siteCampaignId: string,
  kithCampaignId: string
): AdoptInput {
  return site === 'salvageunion'
    ? { ...names, gameId: siteCampaignId, kithCampaignId }
    : { ...names, campaignId: siteCampaignId, kithCampaignId }
}

/** The site's page as a table link holds it (`addLink`'s rule), or none. */
function pageOf(url: string): string | undefined {
  try {
    return httpsUrl(url)
  } catch {
    return undefined
  }
}

/** Whether they have signed in to Kith: a sign-in account, not only a row a roster made. */
export async function hasSignedIn(env: Env, userId: PersonId): Promise<boolean> {
  const row = await db(env)
    .select({ id: schema.signInAccounts.accountId })
    .from(schema.signInAccounts)
    .where(signInAccountOf(userId, await discordOf(env, userId)))
    .get()
  return row !== undefined
}

/**
 * Ask the sites to link this GM's back-ported tables, once they have signed
 * in. Never throws: a sign-in is never held up or failed by a site.
 */
export async function bringOnto(
  env: Env,
  userId: PersonId,
  now: Date = new Date(),
  until: number = Date.now() + BUDGET_MS
): Promise<void> {
  try {
    // Not for an account switched off: its campaigns wait until it is back.
    if (!(await hasSignedIn(env, userId)) || (await isOff(env, userId))) return
    const at = Math.floor(now.getTime() / 1000)
    await uncover(env, userId, at)
    const d = db(env)
    const waiting = await d
      .select()
      .from(schema.siteBackports)
      .where(
        and(
          eq(schema.siteBackports.gmUserId, userId),
          eq(schema.siteBackports.state, 'waiting'),
          or(
            isNull(schema.siteBackports.claimedAt),
            lt(schema.siteBackports.claimedAt, at - CLAIM_SECONDS)
          )
        )
      )
      // Never asked first: one whose site was away last time waits behind them.
      .orderBy(asc(schema.siteBackports.claimedAt))
      .all()
    for (const row of waiting) {
      if (Date.now() > until) return
      await adoptOne(env, row, at, until)
    }
  } catch (error) {
    console.error('backport: bringing onto Kith failed', userId, error)
  }
}

/**
 * Signed in, their tables are theirs at once, whatever the sites answer: each
 * shown to its members (the run makes it organisers-only) and run by them as
 * its GM.
 */
export async function uncover(env: Env, userId: PersonId, at: number): Promise<void> {
  // Once only: after that the table is theirs, and what they make of it stands.
  const fresh = `SELECT campaign_id FROM site_backports
    WHERE gm_user_id = ?1 AND uncovered_at IS NULL`
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO campaign_members (campaign_id, user_id, role)
       SELECT campaign_id, ?1, 'gm' FROM (${fresh})
       WHERE true
       ON CONFLICT (campaign_id, user_id) DO UPDATE SET role = 'gm'`
    ).bind(userId),
    env.DB.prepare(
      `UPDATE campaigns SET visibility = 'members'
       WHERE visibility = 'organisers' AND id IN (${fresh})`
    ).bind(userId),
    env.DB.prepare(
      'UPDATE site_backports SET uncovered_at = ?2 WHERE gm_user_id = ?1 AND uncovered_at IS NULL'
    ).bind(userId, at)
  ])
}

type Row = typeof schema.siteBackports.$inferSelect

/** One row: claimed, asked of its site, and settled by the answer (or let go to try again). */
async function adoptOne(env: Env, row: Row, at: number, until: number): Promise<void> {
  const d = db(env)
  const key = and(
    eq(schema.siteBackports.site, row.site),
    eq(schema.siteBackports.siteCampaignId, row.siteCampaignId),
    eq(schema.siteBackports.state, 'waiting')
  )
  // Claimed by one try at a time: a sign-in and the sweep at once ask the site once.
  const claimed = await d
    .update(schema.siteBackports)
    .set({ claimedAt: at })
    .where(
      and(
        key,
        or(
          isNull(schema.siteBackports.claimedAt),
          lt(schema.siteBackports.claimedAt, at - CLAIM_SECONDS)
        )
      )
    )
    .returning({ site: schema.siteBackports.site })
  if (claimed.length === 0) return
  // Only while this try still holds it: a try whose claim ran out changes nothing.
  const held = and(key, eq(schema.siteBackports.claimedAt, at))
  const site = row.site as Site
  const bound = SITES[site].binding(env)
  const letGo = () => d.update(schema.siteBackports).set({ claimedAt: null }).where(held)
  if (!KITH_ID.test(row.campaignId)) {
    // No site takes it, and never will: kept as a refusal, not asked again.
    await d
      .update(schema.siteBackports)
      .set({
        state: 'refused',
        refusal: 'Not a Kith.town campaign id the sites take',
        settledAt: at
      })
      .where(held)
    return
  }
  if (bound === undefined) return void (await letGo())
  let answer: unknown
  try {
    // Never past the budget: the time left, or the sites' own timeout if sooner.
    answer = await withTimeout(
      linkOrAdopt(env, bound, row),
      Math.max(1000, Math.min(SITE_ASK_MS, until - Date.now()))
    )
  } catch (error) {
    console.error(`backport: ${site} away`, row.siteCampaignId, error)
    // A call that timed out may still land there: its claim stands until it runs
    // out, so the next try comes after it, and finds it done (both sites answer
    // the same Game or campaign and table again as linked). One that failed
    // outright lets go now.
    if (!(error instanceof SiteTimeout)) await letGo()
    return
  }
  // A site's answer is data: anything but a refusal or an https page is no answer.
  const said = answer as { ok?: unknown; url?: unknown; refusal?: unknown } | null
  const url = said?.ok === true && isHttps(said.url) ? pageOf(said.url) : undefined
  const refusal =
    said?.ok === false && typeof said.refusal === 'string' ? said.refusal.slice(0, 200) : undefined
  if (url === undefined && refusal === undefined) {
    // Linked there or not, it can't be told: tried again once the claim runs out.
    console.error(`backport: ${site} answered nothing Kith.town can keep`, row.siteCampaignId)
    return
  }
  await settle(env, row, at, url === undefined ? { refusal: refusal ?? null } : { url })
}

/**
 * The site asked to link its campaign: by `link` where it keeps copies (`src/campaign-copy.ts`),
 * with what it had merged at once, or by `adopt`.
 */
async function linkOrAdopt(env: Env, bound: KithSiteBinding, row: Row): Promise<unknown> {
  const { site, siteCampaignId, campaignId, gmUserId: gm } = row
  const campaign = await db(env).query.campaigns.findFirst({
    columns: { name: true },
    where: eq(schema.campaigns.id, campaignId)
  })
  const name = campaign?.name ?? ''
  const answer = await askLink(env, site, { campaignId, siteCampaignId, name, gm })
  if (answer === null)
    return bound.adopt(adoptInput(site, await siteNamesOf(env, gm), siteCampaignId, campaignId))
  if (!answer.ok) return answer
  if (answer.siteCampaignId !== siteCampaignId) throw new Error(`${site} linked another campaign`)
  await makeLink(env, {
    campaignId,
    site,
    siteCampaignId,
    gm,
    siteName: answer.name,
    side: answer
  })
  if (answer.name !== undefined) await takeSiteName(env, row, answer.name)
  return answer
}

/**
 * Made for the site's campaign, and just now shown to its GM: the name they gave it there since
 * is its name. Not over one it had on Kith first (`PICKED`).
 */
async function takeSiteName(env: Env, row: Row, siteName: string): Promise<void> {
  const name = siteName.trim().slice(0, SITE_NAME_LIMIT)
  if (name === '') return
  await env.DB.prepare(
    `UPDATE campaigns SET name = ?2, updated_at = unixepoch() WHERE id = ?1 AND name != ?2
       AND NOT EXISTS (SELECT 1 FROM audit_log WHERE target_type = 'campaign' AND target_id = ?1
         AND action IN ('${PICKED}', 'campaign.update'))`
  )
    .bind(row.campaignId, name)
    .run()
}

/**
 * A campaign its site has just made and linked, as it asked for this side of it: shown to its GM
 * and settled at once, with nothing more to ask the site (`src/gateway/`).
 */
export async function linkedFromSite(
  env: Env,
  site: Site,
  gm: PersonId,
  ask: { campaignId: string; siteCampaignId: string; name: string; side: SiteSide }
): Promise<void> {
  const { campaignId, siteCampaignId, name, side } = ask
  const at = Math.floor(Date.now() / 1000)
  await uncover(env, gm, at)
  await makeLink(env, { campaignId, site, siteCampaignId, gm, siteName: name, side })
  // Refused once, it is the site's own ask now.
  const [row] = await db(env)
    .update(schema.siteBackports)
    .set({ state: 'waiting', refusal: null, claimedAt: at })
    .where(
      and(
        eq(schema.siteBackports.site, site),
        eq(schema.siteBackports.siteCampaignId, siteCampaignId),
        ne(schema.siteBackports.state, 'linked')
      )
    )
    .returning()
  if (row === undefined) return
  await settle(env, row, at, { url: side.url })
}

/** A row settled by its site's answer: linked, with the site's page, or refused. */
async function settle(
  env: Env,
  row: Row,
  at: number,
  answer: { url: string } | { refusal: string | null }
): Promise<void> {
  const { name } = SITES[row.site]
  const url = 'url' in answer ? answer.url : undefined
  const refusal = 'refusal' in answer ? answer.refusal : null
  // Settled in one go, and only while this try holds the row, so a try that
  // settles nothing changes nothing: linked, the site's page is one of the
  // table's links, and whoever plays there already gets a seat on the site by a
  // job each, which asks again while the site can't be reached.
  const stillHeld = `site = ?1 AND site_campaign_id = ?2 AND state = 'waiting' AND claimed_at = ?3`
  const keyArgs = [row.site, row.siteCampaignId, at] as const
  const linkId = crypto.randomUUID()
  await env.DB.batch([
    ...(url === undefined
      ? []
      : [
          env.DB.prepare(
            `INSERT INTO links (id, target_type, target_id, label, url, kind, visibility, position)
             SELECT ?4, 'campaign', campaign_id, ?5, ?6, 'vtt', 'members',
               (SELECT COALESCE(MAX(position), 0) + 1 FROM links
                WHERE target_type = 'campaign' AND target_id = site_backports.campaign_id)
             FROM site_backports WHERE ${stillHeld}`
          ).bind(...keyArgs, linkId, name, url),
          env.DB.prepare(
            `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail)
             SELECT ?4, gm_user_id, 'link.add', 'link', ?5, json_object('targetType', 'campaign',
               'targetId', campaign_id, 'label', ?6, 'url', ?7, 'visibility', 'members')
             FROM site_backports WHERE ${stillHeld}`
          ).bind(...keyArgs, crypto.randomUUID(), linkId, name, url),
          ...followOnto(env, {
            sql: `SELECT campaign_id, site FROM site_backports WHERE ${stillHeld}`,
            binds: keyArgs
          })
        ]),
    env.DB.prepare(
      `UPDATE site_backports SET state = ?4, refusal = ?5, settled_at = ?3 WHERE ${stillHeld}`
    ).bind(...keyArgs, url === undefined ? 'refused' : 'linked', refusal)
  ])
}

/**
 * The hourly sweep: every GM with a table still waiting who has signed in
 * since, or whose site was away when they did. Then those linked before their site kept copies.
 */
export async function sweepBackports(env: Env, now: Date = new Date()): Promise<void> {
  const gms = await db(env)
    .selectDistinct({ userId: schema.siteBackports.gmUserId })
    .from(schema.siteBackports)
    .innerJoin(schema.signInAccounts, eq(personOfSignIn, schema.siteBackports.gmUserId))
    .where(eq(schema.siteBackports.state, 'waiting'))
    // In no fixed order, so a site away for the first few never starves the rest.
    .orderBy(sql`random()`)
    .all()
  const until = Date.now() + BUDGET_MS
  for (const { userId } of gms) {
    if (Date.now() > until) return
    await bringOnto(env, userId, now, until)
  }
  await sweepLinks(env, until)
}
