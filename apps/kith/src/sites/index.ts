import type { PersonId } from '../people.ts'
import type { Env } from '../env.ts'
import { siteNamesOf } from './names.ts'

/**
 * A site's `KithSite` entrypoint, as Kith's service binding reaches it: the
 * kit's one contract (`kithtown/worker/kith`), which each site's class
 * implements, so a change on either side that the other misses is a type error.
 */
export type { KithSite as KithSiteBinding } from '@kithtown/worker/kith'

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
