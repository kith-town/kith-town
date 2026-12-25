import type { Site } from './sites.ts'

/** Every address a site's sheets have had, its Worker's own included: a link saved under any still names it. */
const HOSTS: Record<Site, readonly string[]> = {
  salvageunion: [
    'salvageunion.io',
    'intheunionnow.com',
    'su-srd.alxjrvs.workers.dev',
    'staging.salvageunion.io'
  ],
  'duality-town': [
    'duality.town',
    'daggerheart.town',
    'duality-town.alxjrvs.workers.dev',
    'staging.duality.town'
  ]
}

const SITES = Object.keys(HOSTS) as Site[]

/** Whether a sheet's link is to the site. */
export function linksTo(site: Site, url: string): boolean {
  try {
    return HOSTS[site].includes(new URL(url).hostname.replace(/^www\./, ''))
  } catch {
    return false
  }
}

/** The site a sheet's link is to, if any. */
export const siteOfSheet = (url: string): Site | undefined => SITES.find(site => linksTo(site, url))
