/**
 * A campaign is made on a game site too, as it is made here or later.
 * One site at a time: it is claimed first (`site_making`), so pressing twice, two GMs at
 * once, or another site while a slow one is still at it, never leaves it on both.
 */
import { type AlsoMade, alsoMakeOn } from './also-make.ts'
import type { Env } from './env.ts'
import type { PersonId } from './people.ts'
import { MAKING_SECONDS, PICKED } from './site-arrival.ts'
import { freeToMake } from './site-campaigns.ts'
import { type Site, SITES } from './sites.ts'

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
 * at it already, `taken` when it isn't free (`freeToMake`), `unsure` when that can't be told.
 */
export function makeOnToo(
  env: Env,
  site: Site,
  campaignId: string,
  actor: PersonId,
  waitUntil: WaitUntil
): Promise<AlsoMade | 'making' | 'taken' | 'unsure'> {
  return claimed(env, site, campaignId, waitUntil, async later => {
    // Asked once it is claimed, so nothing can take it between the answer and the making.
    const free = await freeToMake(env, site, actor, campaignId)
    if (free !== true) return free === undefined ? 'unsure' : 'taken'
    // Theirs before the site's: never one to go with it (`src/site-gone.ts`). Said before the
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
