import { perSite, SITE_IDS, type Site } from '../game-sites.ts'

/** Every address a site's sheets have had: a link saved under any still names it. */
const HOSTS = perSite(({ live, staging, oldHosts }) => [
  new URL(live).hostname,
  new URL(staging).hostname,
  ...oldHosts
])

/** Whether a sheet's link is to the site. */
export function linksTo(site: Site, url: string): boolean {
  try {
    return HOSTS[site].includes(new URL(url).hostname.replace(/^www\./, ''))
  } catch {
    return false
  }
}

/** The site a sheet's link is to, if any. */
export const siteOfSheet = (url: string): Site | undefined =>
  SITE_IDS.find(site => linksTo(site, url))

/** The longest name or site id Kith takes from a site. */
export const SITE_NAME_LIMIT = 100
export const SITE_CAMPAIGN_ID_LIMIT = 100
