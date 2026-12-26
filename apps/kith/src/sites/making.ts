/**
 * A campaign is made on a game site too, as it is made here or later.
 * One site at a time: it is claimed first (`site_making`), so pressing twice, two GMs at
 * once, or another site while a slow one is still at it, never leaves it on both.
 */
import { eq } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { linkMade, MAKING_SECONDS, PICKED } from './arrival.ts'
import { tablesToLink } from './campaigns.ts'
import { KITH_ID, type Site, SITES, SiteTimeout, withTimeout } from './index.ts'
import { askLink, makeLink } from './linking.ts'

/** The site this campaign is being made on just now. */
export async function makingOn(env: Env, campaignId: string): Promise<Site | null> {
  const row = await env.DB.prepare(
    'SELECT site FROM site_making WHERE campaign_id = ?1 AND started_at > unixepoch() - ?2'
  )
    .bind(campaignId, MAKING_SECONDS)
    .first<{ site: Site }>()
  return row?.site ?? null
}

type WaitUntil = (work: Promise<unknown>) => void

/**
 * Runs `make` with the campaign claimed for `site`, held until what it leaves to `later`
 * has settled too; `making` while a site has it already.
 */
async function claimed<T>(
  env: Env,
  site: Site,
  campaignId: string,
  waitUntil: WaitUntil,
  make: (later: WaitUntil) => Promise<T>
): Promise<T | 'making'> {
  const at = Math.floor(Date.now() / 1000)
  const claim = await env.DB.prepare(
    `INSERT INTO site_making (campaign_id, site, started_at) VALUES (?1, ?2, ?3)
     ON CONFLICT DO UPDATE SET site = excluded.site, started_at = excluded.started_at
       WHERE started_at <= ?3 - ?4`
  )
    .bind(campaignId, site, at, MAKING_SECONDS)
    .run()
  if (claim.meta.changes === 0) return 'making'
  const release = () =>
    env.DB.prepare(
      'DELETE FROM site_making WHERE campaign_id = ?1 AND site = ?2 AND started_at = ?3'
    )
      .bind(campaignId, site, at)
      .run()
      // Kept, it counts for two minutes and no more.
      .catch((error: unknown) => console.error('site_making not released', campaignId, error))
  let late: Promise<unknown> | undefined
  const made = make(work => {
    late = work
  })
  const over = made
    .then(() => late)
    .catch(() => undefined)
    .then(release)
  // From the start, so a page closed while the site is at it stops none of it.
  waitUntil(over)
  await made.catch(() => undefined)
  if (late === undefined) await over
  return made
}

/** `alsoMakeOn` for a campaign just made. Made here all the same if it can't be claimed. */
export async function makeOnAsWell(
  env: Env,
  site: Site,
  campaignId: string,
  actor: PersonId,
  waitUntil: WaitUntil
): Promise<AlsoMade> {
  const made = await claimed(env, site, campaignId, waitUntil, later =>
    alsoMakeOn(env, site, campaignId, actor, later)
  ).catch((error: unknown) => {
    console.error(`${site} not asked to make a campaign`, campaignId, error)
    return 'making' as const
  })
  if (made !== 'making') return made
  const { name } = SITES[site]
  return {
    site,
    refusal: `${name} couldn’t be asked, so the campaign is on Kith.town only for now. Make it there later, from its Settings tab.`
  }
}

/**
 * `alsoMakeOn` for a campaign made before, or why it isn't tried: `making` while a site is
 * at it already, `taken` when it isn't theirs to link (`tablesToLink`).
 */
export function makeOnToo(
  env: Env,
  site: Site,
  campaignId: string,
  actor: PersonId,
  waitUntil: WaitUntil
): Promise<AlsoMade | 'making' | 'taken'> {
  return claimed(env, site, campaignId, waitUntil, async later => {
    // Asked once it is claimed, so nothing can take it between the answer and the making.
    if ((await tablesToLink(env, actor, campaignId, true)).length === 0) return 'taken'
    // Theirs before the site's: never one to go with it (`src/sites/gone.ts`). Said before the
    // site is asked, which may make it there without Kith hearing so.
    await env.DB.prepare(
      `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail)
       SELECT ?1, ?2, ?3, 'campaign', ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM audit_log
         WHERE target_type = 'campaign' AND target_id = ?4 AND action = ?3)`
    )
      .bind(crypto.randomUUID(), actor, PICKED, campaignId, JSON.stringify({ site }))
      .run()
    return alsoMakeOn(env, site, campaignId, actor, later, true)
  })
}

/** What the GM is told of the site: its page there, or why it isn't made. */
export type AlsoMade = { site: Site; url: string } | { site: Site; refusal: string; slow?: true }

/**
 * Make the table `campaignId` on `site` too, for `actor`, and keep the page
 * the site answers as one of its links. Never throws: a site away or refusing
 * is answered in words.
 */
export async function alsoMakeOn(
  env: Env,
  site: Site,
  campaignId: string,
  actor: PersonId,
  /** The request's `waitUntil`: a site too slow to answer in time finishes, and is linked, after. */
  waitUntil: (work: Promise<unknown>) => void = () => undefined,
  /** They had it here already, and it was not made just now. */
  already = false
): Promise<AlsoMade> {
  const { name, binding } = SITES[site]
  const away: AlsoMade = {
    site,
    refusal: `${name} couldn’t be reached, so the campaign is on Kith.town only for now. Make it there later, from its Settings tab.`
  }
  // The sites read a Kith table's id as `kithtown/client` does: 64 characters at most.
  if (!KITH_ID.test(campaignId))
    return {
      site,
      refusal: `The name it was made with is too long for ${name}, so it is on Kith.town only.`
    }
  if (binding(env) === undefined) return away
  try {
    const campaign = await db(env)
      .select({ name: schema.campaigns.name })
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, campaignId))
      .get()
    if (!campaign) return away
    // The site's work and keeping its page here, as one: finished after the answer if slow.
    const work = (async (): Promise<AlsoMade> => {
      const answer = await askLink(env, site, { campaignId, name: campaign.name, gm: actor })
      if (!answer.ok) return { site, refusal: `${name} said: ${answer.refusal}` }
      try {
        const page = linkMade(env, {
          campaignId,
          site,
          label: name,
          url: answer.url,
          actor
        })
        // In one batch, or a try again would find it taken.
        await makeLink(
          env,
          {
            campaignId,
            site,
            siteCampaignId: answer.siteCampaignId,
            gm: actor,
            siteName: answer.name,
            side: answer
          },
          page
        )
      } catch (error) {
        // Made there; only the link here is missing. The GM still gets the page, or, with
        // it on the Settings tab to do again, is asked to.
        console.error(`${site} link not kept`, error)
        if (already)
          return { site, refusal: `${name} has it now, but it isn’t linked here yet. Try again.` }
      }
      return { site, url: answer.url }
    })()
    try {
      return await withTimeout(work)
    } catch (error) {
      if (!(error instanceof SiteTimeout)) throw error
      waitUntil(
        work.then(
          late => {
            if ('refusal' in late)
              console.error(`${site} refused a campaign late`, campaignId, late.refusal)
          },
          (late: unknown) => console.error(`${site} link failed late`, late)
        )
      )
      return {
        site,
        refusal: `${name} is taking a while. It will be linked here once it is made there.`,
        slow: true
      }
    }
  } catch (error) {
    // Away, or a read here failing: the table is made on Kith all the same.
    console.error(`${site} link failed`, error)
    return away
  }
}
