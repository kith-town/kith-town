/**
 * The game sites a table made on Kith can be made on too (salvageunion.io and
 * Duality.town). Each site exports a `KithSite` entrypoint; Kith binds it by
 * service binding (`cloudflare.config.ts` `services`, props `{ caller: 'kith' }`)
 * and asks it to `provision` the table: the site finds or makes the GM's
 * account there by the name both products give them (their Discord id, or
 * `account:<id>` without Discord, `KITH_PERSON` in `kithtown/worker/kith`), makes its own campaign (a Game on
 * salvageunion.io), already linked back to this table, and answers its page.
 *
 * Kith keeps that page as one of the table's links, so its members find it.
 * The site is never needed: a site unbound, away or refusing leaves the table
 * made on Kith, and the GM is told why.
 */
import type { KithSite as KithSiteBinding } from '@kithtown/worker/kith'
import type { PersonId } from './people.ts'
import { eq } from 'drizzle-orm'
import { db, schema } from './db/index.ts'
import type { Env } from './env.ts'
import { canAct } from './hub/visibility.ts'
import { circleOf } from './circles/index.ts'
import { kithPersonOf, siteNamesOf } from './site-names.ts'

/**
 * A site's `KithSite` entrypoint, as Kith's service binding reaches it: the
 * kit's one contract (`kithtown/worker/kith`), which each site's class
 * implements, so a change on either side that the other misses is a type error.
 */
export type {
  AdoptCall as AdoptInput,
  KithSite as KithSiteBinding,
  ProvisionInput,
  SeatInput,
  UnseatInput
} from '@kithtown/worker/kith'

export const SITES = {
  salvageunion: {
    name: 'SalvageUnion.io',
    game: 'Salvage Union',
    binding: (env: Env) => env.SALVAGEUNION
  },
  'duality-town': {
    name: 'Duality.town',
    game: 'Daggerheart',
    binding: (env: Env) => env.DUALITY_TOWN
  }
} as const

export type Site = keyof typeof SITES

/**
 * The sites whose gateway calls may name a person without Discord
 * (`account:<Kith account id>`), and for whom Kith makes a table for such a
 * GM: each joins once its sign-in names people as Kith does and its `KithSite`
 * finds and makes accounts as people (`centralNames`, `accountForPerson`,
 * `withoutDiscord` in `kithtown/worker`). Kith's own calls send such a person
 * to every site; one that has not joined refuses them, as before.
 */
export const TAKES_WITHOUT_DISCORD: ReadonlySet<Site> = new Set<Site>([
  'salvageunion',
  'duality-town'
])

export const SITE_IDS = Object.keys(SITES) as [Site, ...Site[]]

export class SiteTimeout extends Error {}

export function isHttps(url: unknown): url is string {
  if (typeof url !== 'string') return false
  try {
    return new URL(url).protocol === 'https:'
  } catch {
    return false
  }
}

/** How long a site may take to make a table before it counts as away. */
const SITE_TIMEOUT_MS = 15_000

/**
 * What `site` says of `person` on its campaign linked to the Kith table
 * `campaignId`: whether they are seated there, and that campaign's GM, who
 * must still run the table here (`canAct`): a site's invite, or its GM taking
 * somebody off, is its GM's say-so only while they run the Kith table too.
 * Asked of the site Kith binds, so only that site's own Worker answers: null
 * for a campaign of other GMs', or none, and `away` when it could not say.
 */
export async function siteSays(
  env: Env,
  site: Site,
  campaignId: string,
  person: PersonId
): Promise<{ seated: boolean; gm: PersonId } | null | 'away'> {
  const bound = SITES[site].binding(env)
  if (bound === undefined || !KITH_ID.test(campaignId)) return null
  try {
    const answer = await withTimeout(
      bound.seated({
        ...(await siteNamesOf(env, person)),
        kithCampaignId: campaignId
      })
    )
    if (typeof answer?.gm !== 'string') return null
    const gm = await kithPersonOf(env, answer.gm)
    if (gm === null) return null
    const campaign = await db(env)
      .select({ circleId: schema.campaigns.circleId })
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, campaignId))
      .get()
    if (!campaign) return null
    if (!(await canAct(env, gm, { circleId: circleOf(campaign), campaignId }))) return null
    return { seated: answer.seated === true, gm }
  } catch (error) {
    console.error(`${site} could not vouch for a seat`, campaignId, error)
    return 'away'
  }
}

/** A Kith table id the sites take (their own check, as they make it). */
export const KITH_ID = /^[A-Za-z0-9_-]{1,64}$/

export function withTimeout<T>(work: Promise<T>, ms: number = SITE_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SiteTimeout('site timed out')), ms)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

/**
 * One game site, as the Account page lists it: whether the person has an
 * account there and the page where they download or delete it, or that the
 * site could not be asked. Sign-in stays each site's own; this only points.
 */
export type SiteAccount =
  | { site: Site; name: string; held: boolean; url: string }
  | { site: Site; name: string; unreachable: true }

/** How long the Account page waits on a site before saying it could not be reached. */
const ACCOUNT_TIMEOUT_MS = 3_000

/** Every game site's answer for the person, in `SITES` order. Never throws. */
export async function siteAccounts(env: Env, person: PersonId): Promise<SiteAccount[]> {
  return Promise.all(
    SITE_IDS.map(async (site): Promise<SiteAccount> => {
      const { name, binding } = SITES[site]
      const unreachable = { site, name, unreachable: true } as const
      const bound = binding(env)
      if (bound === undefined) return unreachable
      const names = await siteNamesOf(env, person).catch((error: unknown) => {
        console.error('site names not read', error)
        return null
      })
      if (names === null) return unreachable
      try {
        const answer = await withTimeout(bound.account(names), ACCOUNT_TIMEOUT_MS)
        if (typeof answer?.held !== 'boolean' || !isHttps(answer.url)) return unreachable
        return { site, name, held: answer.held, url: answer.url }
      } catch (error) {
        console.error(`${site} account lookup failed`, error)
        return unreachable
      }
    })
  )
}

/** A call refused because the site's Worker is from before it had that method. */
export const lacksMethod = (error: unknown): boolean =>
  error instanceof Error && /does not implement the method/.test(error.message)
