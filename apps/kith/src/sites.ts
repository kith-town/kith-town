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
import { avatarUrl } from './hub/people.ts'
import { canAct } from './hub/visibility.ts'
import { circleOf } from './circles/index.ts'
import { linkMade } from './site-arrival.ts'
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
  salvageunion: { name: 'SalvageUnion.io', binding: (env: Env) => env.SALVAGEUNION },
  'duality-town': { name: 'Duality.town', binding: (env: Env) => env.DUALITY_TOWN }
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
  const bound = binding(env)
  if (bound === undefined) return away
  try {
    const d = db(env)
    const [user, campaign] = await Promise.all([
      d
        .select({
          username: schema.users.username,
          globalName: schema.users.globalName,
          avatar: schema.users.avatar,
          discordId: schema.users.discordId
        })
        .from(schema.users)
        .where(eq(schema.users.id, actor))
        .get(),
      d
        .select({ name: schema.campaigns.name })
        .from(schema.campaigns)
        .where(eq(schema.campaigns.id, campaignId))
        .get()
    ])
    if (!campaign) return away
    // The site's work and keeping its page here, as one: finished after the answer if slow.
    const work = (async (): Promise<AlsoMade> => {
      const answer = await bound.provision({
        ...(await siteNamesOf(env, actor)),
        ...(user?.username ? { username: user.username } : {}),
        name: user?.globalName ?? user?.username ?? '',
        avatarUrl: avatarUrl(user?.discordId ?? null, user?.avatar ?? null),
        kithCampaignId: campaignId,
        campaignName: campaign.name
      })
      if (!answer.ok) return { site, refusal: `${name} said: ${answer.refusal}` }
      if (!isHttps(answer.url)) {
        console.error(`${site} answered a page that is not https`, answer.url)
        return {
          site,
          refusal: `${name} made the campaign, but its page there couldn’t be kept here. Find it in your campaigns on ${name}.`
        }
      }
      // Asked about one made before, a site may answer the campaign it made for it once, which
      // its GM has linked to another since.
      if (already && !(await holds(bound, campaignId)))
        return {
          site,
          refusal: `${name} has a campaign it made for this one before, and it isn’t linked to this one any more. Link it there again, or delete it there and try again.`
        }
      try {
        await linkMade(env, {
          campaignId,
          site,
          label: name,
          url: answer.url,
          name: campaign.name,
          already,
          actor
        })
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
          (late: unknown) => console.error(`${site} provision failed late`, late)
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
    console.error(`${site} provision failed`, error)
    return away
  }
}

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

/** Whether the site has a campaign linked to this one. One from before it could say is taken to. */
const holds = (site: KithSiteBinding, kithCampaignId: string): Promise<boolean> =>
  site.linked({ kithCampaignId }).catch((error: unknown) => {
    if (lacksMethod(error)) return true
    throw error
  })

/** A call refused because the site's Worker is from before it had that method. */
export const lacksMethod = (error: unknown): boolean =>
  error instanceof Error && /does not implement the method/.test(error.message)
