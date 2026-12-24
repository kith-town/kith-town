/**
 * A campaign made on a game site gets its Kith side at once (Jrvs,
 * 2026-12-16: "creating a campaign automatically sets up the kith side").
 *
 * The site's Worker asks through KithGateway (`POST /v1/site-campaigns`) as
 * the GM who made it. Kith makes a table for it in the GM's own "My campaigns"
 * circle, its id the name's slug plus a mark, and a `site_backports` row saying which
 * campaign on which site it stands for: the same as a back-ported campaign,
 * so the rest is `src/backport.ts`'s. A GM who has signed in to Kith has the
 * table shown and run by them at once and the site asked to link it
 * (`bringOnto`); one who has not finds it waiting for their first sign-in,
 * seen by nobody until then.
 *
 * Asked twice for one campaign, it answers the same table: a site that lost
 * the first answer asks again safely.
 *
 * A GM who already has the table here picks it instead (Jrvs, 2026-12-22): the
 * site lists the ones it may offer (`GET /v1/site-campaigns`, `tablesToLink`)
 * and names the pick as `campaignId`, which then stands for the campaign.
 */
import { and, asc, eq, inArray, isNull, like, ne, or, sql } from 'drizzle-orm'
import { SiteCampaignStart } from './api/v1/site-contract.ts'
import { db, schema } from './db/index.ts'
import { mintId } from './db/ids.ts'
import type { Env } from './env.ts'
import { SITE_ORIGINS } from './origins.ts'
import type { PersonId } from './people.ts'
import { SITE_CAMPAIGN_ID_LIMIT, SITE_NAME_LIMIT } from './site-limits.ts'
import { MAKING_SECONDS, PICKED } from './site-arrival.ts'
import { copiedOn } from './site-links.ts'
import type { SiteSide } from './site-linking.ts'
import { siteNamesOf } from './site-names.ts'
import { KITH_ID, lacksMethod, SITE_IDS, SITES, siteSays, type Site, withTimeout } from './sites.ts'

/** The circle a GM's site tables go in. */
const MY_CAMPAIGNS = 'My campaigns'
/** Its names: one made before Kith said "campaign" is still "My tables". */
const CIRCLE_NAMES = [MY_CAMPAIGNS, 'My tables']

/** What a site asks for: its own id for the campaign, its name, and the table its GM picked, if one. */
export interface SiteCampaignInput {
  readonly siteCampaignId: string
  readonly name: string
  readonly campaignId?: string
  /** What the site has of it, from one that keeps copies (`src/campaign-copy.ts`). */
  readonly side?: SiteSide
}

/** The table that stands for it on Kith, and whether this ask made it. */
export interface SiteCampaignAnswer {
  readonly campaignId: string
  readonly created: boolean
}

/** A request body read as an ask, or why it isn't one. */
export function siteCampaignInput(body: unknown): SiteCampaignInput | string {
  const ask = (body ?? {}) as {
    siteCampaignId?: unknown
    name?: unknown
    campaignId?: unknown
    site?: unknown
  }
  const id = typeof ask.siteCampaignId === 'string' ? ask.siteCampaignId.trim() : ''
  const name = typeof ask.name === 'string' ? ask.name.trim() : ''
  if (id === '' || id.length > SITE_CAMPAIGN_ID_LIMIT)
    return `siteCampaignId is the site’s own id for the campaign, 1 to ${SITE_CAMPAIGN_ID_LIMIT} characters.`
  if (name === '' || name.length > SITE_NAME_LIMIT)
    return `name is the campaign’s name, 1 to ${SITE_NAME_LIMIT} characters.`
  const { campaignId } = ask
  const site = SiteCampaignStart.shape.site.safeParse(ask.site)
  if (!site.success)
    return 'site is what your site has of the campaign: its url, takes and players.'
  const side = site.data === undefined ? {} : { side: site.data }
  if (campaignId === undefined) return { siteCampaignId: id, name, ...side }
  if (typeof campaignId !== 'string' || !KITH_ID.test(campaignId))
    return 'campaignId is the id of a Kith.town campaign.'
  return { siteCampaignId: id, name, campaignId, ...side }
}

/** A table id from a name: lower-case words joined by dashes, or `table` when none are left. */
function slugOf(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      // Room for a `-xxxxxx` suffix inside the 64 characters a Kith id may have (`KITH_ID`).
      .slice(0, 57)
      .replace(/-+$/, '') || 'table'
  )
}

/** The site's campaign is another GM's on Kith: a site never moves a table between GMs. */
export class SiteCampaignClash extends Error {
  constructor() {
    super('That campaign is already run by another GM on Kith.town.')
    this.name = 'SiteCampaignClash'
  }
}

/** The table the GM picked can't stand for the campaign: not theirs to run, over, or on a site already. */
export class SiteCampaignUnfit extends Error {
  constructor() {
    super(
      'That Kith.town campaign can’t be linked: you don’t run it, it has ended, or one of the two is linked already.'
    )
    this.name = 'SiteCampaignUnfit'
  }
}

/** Whether the table they picked is free could not be told just now: worth asking again. */
export class SiteCampaignUnsure extends Error {
  constructor() {
    super('Kith.town couldn’t check that campaign with every game site. Try again in a moment.')
    this.name = 'SiteCampaignUnsure'
  }
}

/** A table one site campaign may still be linked to. */
export interface TableToLink {
  readonly campaignId: string
  readonly name: string
}

/**
 * The tables `gm` runs that no game site has yet, newest first: what a site
 * offers when they start a campaign there. Never one that has ended, a test,
 * one somebody else hosts, or one whose links hold a game site's page. Read from
 * Kith alone, so the list never waits on a site; the pick asks them (`heldByASite`).
 */
export async function tablesToLink(
  env: Env,
  gm: string,
  /** Only this one of them, if it is one. */
  only?: string,
  /** Whether the one asking is who holds it while it is made on a site (`src/site-making.ts`). */
  claimed = false,
  /** The site that says one is its own already, linked there before it kept copies. */
  on?: Site
): Promise<TableToLink[]> {
  const rows = await db(env)
    .select({ campaignId: schema.campaigns.id, name: schema.campaigns.name })
    .from(schema.campaigns)
    .innerJoin(schema.campaignMembers, eq(schema.campaignMembers.campaignId, schema.campaigns.id))
    .leftJoin(schema.circles, eq(schema.circles.id, schema.campaigns.circleId))
    .where(
      and(
        eq(schema.campaignMembers.userId, gm),
        eq(schema.campaignMembers.role, 'gm'),
        only === undefined ? undefined : eq(schema.campaigns.id, only),
        eq(schema.campaigns.kind, 'run'),
        eq(schema.campaigns.staging, 0),
        sql`coalesce(${schema.circles.staging}, 0) = 0`,
        ne(schema.campaigns.state, 'CONCLUDED'),
        // Hidden with its GM's account (`src/privacy/switch-off.ts`).
        isNull(schema.campaigns.offAt),
        // One its site refused is on no site: theirs to link again.
        sql`NOT EXISTS (SELECT 1 FROM ${schema.siteBackports}
          WHERE ${schema.siteBackports.campaignId} = ${schema.campaigns.id}
            AND ${schema.siteBackports.state} != 'refused')`,
        sql`NOT EXISTS (SELECT 1 FROM site_links k WHERE k.campaign_id = ${schema.campaigns.id})`,
        claimed
          ? undefined
          : sql`NOT EXISTS (SELECT 1 FROM site_making k WHERE k.campaign_id = ${schema.campaigns.id}
              AND k.started_at > unixepoch() - ${MAKING_SECONDS})`
      )
    )
    .orderBy(sql`${schema.campaigns.createdAt} DESC`, asc(schema.campaigns.id))
    .all()
  const free = await Promise.all(
    // An id the sites would refuse is never offered.
    rows.map(
      async row => KITH_ID.test(row.campaignId) && !(await linksToASite(env, row.campaignId, on))
    )
  )
  return rows.filter((_, index) => free[index])
}

/** The game sites' campaign pages: any other page there (a rule, a sheet) is only a link. */
const SITE_CAMPAIGN_PAGES = SITE_IDS.map(
  site => [site, `${SITE_ORIGINS[site]}/campaigns/`] as const
)

/**
 * Whether a table's links hold a campaign on a game site. Not those written with its page
 * (`words`), which nobody can take off once that campaign is gone: the pick asks the sites.
 */
async function linksToASite(env: Env, campaignId: string, except?: Site): Promise<boolean> {
  const links = await db(env)
    .select({ url: schema.links.url })
    .from(schema.links)
    .where(and(eq(schema.links.targetType, 'campaign'), eq(schema.links.targetId, campaignId)))
    .all()
  return links.some(({ url }) =>
    SITE_CAMPAIGN_PAGES.some(([site, page]) => site !== except && url.startsWith(page))
  )
}

/**
 * Whether a site says a campaign of its own is on the table: one linked there
 * by hand is known only there. `undefined` when none says so but one could not
 * be asked: the site it is being linked on can't speak for another.
 */
async function heldByASite(
  env: Env,
  campaignId: string,
  gm: string,
  sites: readonly Site[] = SITE_IDS
): Promise<boolean | undefined> {
  const copied = await copiedOn(env, campaignId)
  const answers = await Promise.all(
    sites.map(async site => {
      if (copied.has(site)) return true
      try {
        const bound = SITES[site].binding(env)
        if (bound === undefined) return false
        const names = await siteNamesOf(env, gm)
        const [answer, linked] = await withTimeout(
          Promise.all([
            bound.seated({ ...names, kithCampaignId: campaignId }),
            // Says so too of one whose GM the site can't name. A site from before it had this can't.
            bound.linked({ kithCampaignId: campaignId }).catch((error: unknown) => {
              if (lacksMethod(error)) return false
              throw error
            })
          ]),
          HELD_TIMEOUT_MS
        )
        return linked || typeof answer.gm === 'string' || answer.several === true
      } catch (error) {
        console.error(`${site} could not say whether it holds a table`, campaignId, error)
        return undefined
      }
    })
  )
  return answers.includes(true) ? true : answers.includes(undefined) ? undefined : false
}

/**
 * Whether `gm` may make a campaign they have here on `site` too: theirs to link
 * (`tablesToLink`), and no site says it holds it. Asked by who has claimed it. `undefined` when one couldn't be asked.
 * One `site` holds as theirs already is an earlier try Kith didn't hear the end of: the
 * site answers that same campaign again, so it may be linked now.
 */
export async function freeToMake(
  env: Env,
  site: Site,
  gm: PersonId,
  campaignId: string
): Promise<boolean | undefined> {
  if ((await tablesToLink(env, gm, campaignId, true)).length === 0) return false
  const [here, elsewhere] = await Promise.all([
    heldByASite(env, campaignId, gm, [site]),
    heldByASite(
      env,
      campaignId,
      gm,
      SITE_IDS.filter(other => other !== site)
    )
  ])
  if (elsewhere === true) return false
  if (here === undefined || elsewhere === undefined) return undefined
  if (!here) return true
  const said = await siteSays(env, site, campaignId, gm)
  return said === 'away' ? undefined : said?.gm === gm
}

/** How long a pick waits on a site: the site asking waits on Kith for eight seconds in all. */
const HELD_TIMEOUT_MS = 3_000

/** The table its GM picked, standing for the site's campaign from now on. */
async function pickedTable(
  env: Env,
  site: Site,
  gm: string,
  { siteCampaignId, name, side }: SiteCampaignInput,
  campaignId: string
): Promise<SiteCampaignAnswer> {
  // Asked twice at once, the other ask may have picked it by now: that is the answer.
  const unlessPicked = async (): Promise<SiteCampaignAnswer> => {
    const now = await standsFor(env, site, siteCampaignId, gm)
    if (now?.campaignId !== campaignId || now.state === 'refused') throw new SiteCampaignUnfit()
    return { campaignId, created: false }
  }
  // A site that keeps copies speaks for itself: one it has already may be linked anew.
  const itself = side === undefined ? undefined : site
  const free = await tablesToLink(env, gm, campaignId, false, itself)
  if (!free.some(table => table.campaignId === campaignId)) return unlessPicked()
  const held = await heldByASite(
    env,
    campaignId,
    gm,
    SITE_IDS.filter(one => one !== itself)
  )
  if (held === true) return unlessPicked()
  if (held === undefined) throw new SiteCampaignUnsure()
  const d = db(env)
  const { auditLog, campaigns, siteBackports, siteGone, siteRenames } = schema
  const ours = and(eq(siteBackports.site, site), eq(siteBackports.siteCampaignId, siteCampaignId))
  // What follows waits on the row, and goes with it in one batch: a retry finds all of it done.
  const picked = sql`EXISTS (SELECT 1 FROM ${siteBackports}
    WHERE ${siteBackports.campaignId} = ${campaignId} AND ${ours})`
  // Still theirs to pick, now the sites have answered, and nobody else's meanwhile.
  const pickable = sql`EXISTS (SELECT 1 FROM campaigns c
      JOIN campaign_members m ON m.campaign_id = c.id AND m.user_id = ${gm} AND m.role = 'gm'
      WHERE c.id = ${campaignId} AND c.state != 'CONCLUDED' AND c.off_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM site_backports b
      WHERE b.campaign_id = ${campaignId} AND b.state != 'refused')
    AND NOT EXISTS (SELECT 1 FROM site_making k
      WHERE k.campaign_id = ${campaignId} AND k.started_at > unixepoch() - ${MAKING_SECONDS})`
  const [, made] = await d.batch([
    // A refusal ties neither the table nor the site's campaign to anything any more.
    d
      .delete(siteBackports)
      .where(
        and(
          eq(siteBackports.state, 'refused'),
          or(eq(siteBackports.campaignId, campaignId), ours),
          pickable
        )
      ),
    d
      .insert(siteBackports)
      .select(
        d
          .select({
            site: sql<Site>`${site}`.as('site'),
            siteCampaignId: sql<string>`${siteCampaignId}`.as('site_campaign_id'),
            campaignId: campaigns.id,
            gmUserId: sql<PersonId>`${gm}`.as('gm_user_id'),
            state: sql<'waiting'>`'waiting'`.as('state'),
            refusal: sql<null>`NULL`.as('refusal'),
            // Theirs and in use already: never shown afresh, and never taken for a table nobody
            // saw, which Delete permanently deletes whole (`src/privacy/delete.ts`).
            uncoveredAt: sql<number>`unixepoch()`.as('uncovered_at'),
            claimedAt: sql<null>`NULL`.as('claimed_at'),
            createdAt: sql<number>`unixepoch()`.as('created_at'),
            settledAt: sql<null>`NULL`.as('settled_at')
          })
          .from(campaigns)
          .where(and(eq(campaigns.id, campaignId), pickable))
      )
      .onConflictDoNothing()
      .returning({ campaignId: siteBackports.campaignId }),
    // Says it was theirs before the site's: never one to go with it (`src/site-gone.ts`).
    d.insert(auditLog).select(
      d
        .select({
          id: sql<string>`lower(hex(randomblob(16)))`.as('id'),
          actorUserId: sql<PersonId>`${gm}`.as('actor_user_id'),
          action: sql<string>`${PICKED}`.as('action'),
          targetType: sql<string>`'campaign'`.as('target_type'),
          targetId: siteBackports.campaignId,
          detail: sql`json_object('site', ${site}, 'siteCampaignId', ${siteCampaignId})`.as(
            'detail'
          ),
          createdAt: sql<number>`unixepoch()`.as('created_at')
        })
        .from(siteBackports)
        .where(and(eq(siteBackports.campaignId, campaignId), ours))
    ),
    // In use again: no longer theirs to conclude for its last campaign there.
    d.delete(siteGone).where(and(eq(siteGone.campaignId, campaignId), picked)),
    // The name is Kith's (`src/site-changed.ts`): the site is told it once it has linked it.
    d
      .insert(siteRenames)
      .select(
        d
          .select({
            campaignId: campaigns.id,
            site: sql<Site>`${site}`.as('site'),
            name: campaigns.name,
            triedAt: sql<number>`0`.as('tried_at')
          })
          .from(campaigns)
          .where(and(eq(campaigns.id, campaignId), ne(campaigns.name, name), picked))
      )
      .onConflictDoUpdate({
        target: [siteRenames.campaignId, siteRenames.site],
        set: { name: sql`excluded.name` }
      })
  ])
  if (made.length > 0) return { campaignId, created: true }
  return unlessPicked()
}

async function standsFor(
  env: Env,
  site: Site,
  siteCampaignId: string,
  gm: string
): Promise<{ campaignId: string; state: string } | undefined> {
  const row = await db(env)
    .select({
      campaignId: schema.siteBackports.campaignId,
      gmUserId: schema.siteBackports.gmUserId,
      state: schema.siteBackports.state
    })
    .from(schema.siteBackports)
    .where(
      and(
        eq(schema.siteBackports.site, site),
        eq(schema.siteBackports.siteCampaignId, siteCampaignId)
      )
    )
    .get()
  if (row && row.gmUserId !== gm) throw new SiteCampaignClash()
  return row
}

/** Whether the table was theirs already, and picked for the site's campaign. */
async function wasPicked(
  env: Env,
  site: Site,
  siteCampaignId: string,
  { campaignId }: { campaignId: string }
): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT 1 FROM audit_log WHERE target_type = 'campaign' AND target_id = ?1 AND action = ?2
       AND json_extract(detail, '$.site') = ?3 AND json_extract(detail, '$.siteCampaignId') = ?4`
  )
    .bind(campaignId, PICKED, site, siteCampaignId)
    .first()
  return row !== null
}

/**
 * The circle a GM's site tables go in: their own "My campaigns" (the back-port
 * made one for most site GMs), made the first time. Never a server's circle
 * or a test one, so nobody else, organisers included, sees a table its GM
 * has not yet signed in for. Its slug is the id's mark, like the back-port's,
 * never anything of the GM's: circle pages are public, so a slug must not
 * say who made a campaign on a site. Two asks at once may each make one; the
 * oldest stays and the other, still empty, goes.
 */
export async function circleFor(env: Env, site: Site, gm: string): Promise<string> {
  const d = db(env)
  const mine = and(
    eq(schema.circles.ownerUserId, gm),
    inArray(schema.circles.name, CIRCLE_NAMES),
    isNull(schema.circles.guildId),
    eq(schema.circles.staging, 0),
    like(schema.circles.slug, 'tables-%')
  )
  const first = () =>
    d
      .select({ id: schema.circles.id })
      .from(schema.circles)
      .where(mine)
      .orderBy(asc(schema.circles.createdAt), asc(schema.circles.id))
      .get()
  const owned = await first()
  if (owned) return owned.id

  const id = mintId()
  // A circle somebody named "Tables …" may hold the short slug: the whole id then.
  for (const slug of [`tables-${id.slice(0, 6)}`, `tables-${id}`]) {
    const made = await d
      .insert(schema.circles)
      .values({ id, name: MY_CAMPAIGNS, slug, ownerUserId: gm })
      .onConflictDoNothing()
      .returning({ id: schema.circles.id })
    if (made[0]) break
  }
  const kept = await first()
  if (!kept) throw new Error(`No "${MY_CAMPAIGNS}" circle for ${gm}.`)
  if (kept.id !== id) {
    await d.delete(schema.circles).where(eq(schema.circles.id, id))
    return kept.id
  }
  await d.insert(schema.auditLog).values({
    id: crypto.randomUUID(),
    actorUserId: null,
    action: 'circle.create',
    targetType: 'circle',
    targetId: id,
    detail: { name: MY_CAMPAIGNS, site }
  })
  return id
}

/**
 * The Kith table for a campaign `gm` made on `site`: the one already made for
 * it, or a new one, hidden until they have signed in. The caller then runs
 * `bringOnto(env, gm)`, which shows it to a GM who has and asks the site to
 * link it. Throws `SiteCampaignClash` when another GM's table stands for it, and
 * `SiteCampaignUnfit` when the table they picked can't.
 */
export async function siteCampaign(
  env: Env,
  site: Site,
  gm: string,
  input: SiteCampaignInput
): Promise<SiteCampaignAnswer> {
  let made = await standsFor(env, site, input.siteCampaignId, gm)
  if (input.campaignId !== undefined && (made === undefined || made.state === 'refused'))
    return pickedTable(env, site, gm, input, input.campaignId)
  // A pick its site refused is no campaign of the site's: they want a new one now.
  if (made?.state === 'refused' && (await wasPicked(env, site, input.siteCampaignId, made))) {
    await db(env)
      .delete(schema.siteBackports)
      .where(
        and(
          eq(schema.siteBackports.campaignId, made.campaignId),
          eq(schema.siteBackports.state, 'refused')
        )
      )
    made = undefined
  }
  if (made !== undefined) {
    // Never another table than the one they picked without saying so.
    if (input.campaignId !== undefined && input.campaignId !== made.campaignId)
      throw new SiteCampaignUnfit()
    return { campaignId: made.campaignId, created: false }
  }

  const d = db(env)
  const circleId = await circleFor(env, site, gm)
  const base = slugOf(input.name)
  // Always a marked id: a hidden table never takes a name a GM on Kith may want, and a
  // second try picks another mark in the unlikely case the first was taken meanwhile.
  for (const attempt of [1, 2]) {
    const campaignId = `${base}-${mintId().slice(0, 6)}`
    try {
      await d.batch([
        d.insert(schema.campaigns).values({
          id: campaignId,
          circleId,
          name: input.name,
          kind: 'run',
          state: 'FORMING',
          // Nobody sees it until its GM has signed in (`uncover` shows it then).
          visibility: 'organisers'
        }),
        d.insert(schema.auditLog).values({
          id: crypto.randomUUID(),
          actorUserId: null,
          action: 'campaign.create',
          targetType: 'campaign',
          targetId: campaignId,
          detail: { site, siteCampaignId: input.siteCampaignId }
        }),
        d.insert(schema.siteBackports).values({
          site,
          siteCampaignId: input.siteCampaignId,
          campaignId,
          gmUserId: gm
        })
      ])
      return { campaignId, created: true }
    } catch (error) {
      // Asked twice at once: the batch is all or nothing, so the other ask's table is the one.
      const other = await standsFor(env, site, input.siteCampaignId, gm)
      if (other !== undefined) return { campaignId: other.campaignId, created: false }
      if (attempt === 2) throw error
    }
  }
  throw new Error('unreachable')
}
