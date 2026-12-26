/**
 * The game sites Kith connects to: everything Kith knows of a site, in one entry. The rest of
 * Kith (its bindings, sign-in, links, tables and pages) reads it from here and treats every site
 * alike, so a new site is a new entry, its binding (`cloudflare.config.ts`, `src/env.ts`) and
 * the site's own half (`docs/GAME-SITES.md` at the repo root). No Worker imports: the web app
 * and the database schema share it.
 *
 * Every site has the same addresses: `/auth/hand-off/`, `/campaigns/…` and `/account/`.
 */

interface GameSite {
  /** The site as its players know it. */
  readonly name: string
  /** The game it is for: what a campaign made there is called on Kith. */
  readonly game: string
  /** The service binding that reaches its `KithSite`. */
  readonly binding: string
  readonly live: string
  readonly staging: string
  /** Hosts its sheets had before, its Worker's own included: a link saved under one still names it. */
  readonly oldHosts: readonly string[]
  /** What its players call the stop sign, where the game has a name for it. */
  readonly stopSign?: 'X-Card'
}

/** By the name a site has in its `KITH` binding's props and in Kith's database: it never changes. */
export const GAME_SITES = {
  salvageunion: {
    name: 'SalvageUnion.io',
    game: 'Salvage Union',
    binding: 'SALVAGEUNION',
    live: 'https://salvageunion.io',
    staging: 'https://staging.salvageunion.io',
    oldHosts: ['intheunionnow.com', 'su-srd.alxjrvs.workers.dev']
  },
  'duality-town': {
    name: 'Duality.town',
    game: 'Daggerheart',
    binding: 'DUALITY_TOWN',
    live: 'https://duality.town',
    staging: 'https://staging.duality.town',
    oldHosts: ['daggerheart.town', 'duality-town.alxjrvs.workers.dev'],
    stopSign: 'X-Card'
  }
} as const satisfies Readonly<Record<string, GameSite>>

export type Site = keyof typeof GAME_SITES

export const SITE_IDS = Object.keys(GAME_SITES) as [Site, ...Site[]]

/** What `of` says of each site, by the site. */
export const perSite = <T>(of: (site: GameSite, id: Site) => T): Readonly<Record<Site, T>> =>
  Object.fromEntries(SITE_IDS.map(id => [id, of(GAME_SITES[id], id)])) as Record<Site, T>

export const isSite = (id: unknown): id is Site =>
  typeof id === 'string' && Object.hasOwn(GAME_SITES, id)

/** Every site's name in a sentence: "SalvageUnion.io and Duality.town". */
export const siteNames = (type: 'conjunction' | 'disjunction' = 'conjunction'): string =>
  new Intl.ListFormat('en-US', { type }).format(SITE_IDS.map(id => GAME_SITES[id].name))
