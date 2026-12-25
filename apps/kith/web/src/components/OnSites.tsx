import {
  HAND_OFF_SITE_NAMES,
  siteOfCampaignLink,
  throughHandOff
} from '../../../src/hand-off-sites.ts'
import type { TableLink } from '../api.ts'

/** The game sites a campaign is on, with its page there: made or linked there, that page is one of its links. */
export function sitesOf(links: readonly TableLink[]): { site: string; url: string }[] {
  const found = new Map<string, string>()
  for (const { url } of links) {
    const site = siteOfCampaignLink(url)
    if (site && !found.has(site)) found.set(site, url)
  }
  return [...found].map(([site, url]) => ({ site, url }))
}

/** The way to the campaign's page on its game site, at the top of every tab. */
export function OnSites({ links }: { links: readonly TableLink[] }) {
  return sitesOf(links).map(({ site, url }) => (
    <a
      key={site}
      className="btn"
      href={throughHandOff(url)}
      target="_blank"
      rel="noopener noreferrer"
    >
      Open on {HAND_OFF_SITE_NAMES[site]}
    </a>
  ))
}

/** Their room, before the campaign is read. */
export const OnSitesRoom = ({ sites }: { sites: readonly string[] }) =>
  sites.map(site => (
    <span key={site} className="btn on-sites-room" aria-hidden="true">
      Open on {HAND_OFF_SITE_NAMES[site]}
    </span>
  ))
