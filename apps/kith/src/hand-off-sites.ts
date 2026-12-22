/**
 * The vassal sites' hand-off addresses, and the link to one of their pages
 * that signs the visitor in there as they arrive (Sign in with Kith). No
 * Worker imports: the web app shares it.
 */

import { SITE_ORIGINS } from './origins.ts'

/** Each vassal site's hand-off address, by the name Kith knows it by (`SITES`). */
export const HAND_OFF_SITES: Readonly<Record<string, string>> = {
  salvageunion: `${SITE_ORIGINS.salvageunion}/auth/hand-off/`,
  'duality-town': `${SITE_ORIGINS['duality-town']}/auth/hand-off/`
}

/** Each vassal site's name as its players know it, by the same key. */
export const HAND_OFF_SITE_NAMES: Readonly<Record<string, string>> = {
  salvageunion: 'SalvageUnion.io',
  'duality-town': 'Duality.town'
}

/** The game site whose campaign a link goes to, by the name Kith knows it by. */
export function siteOfCampaignLink(url: string): string | undefined {
  try {
    const { origin, pathname } = new URL(url)
    if (!pathname.startsWith('/campaigns/')) return undefined
    return Object.keys(HAND_OFF_SITES).find(
      site => new URL(HAND_OFF_SITES[site]!).origin === origin
    )
  } catch {
    return undefined
  }
}

/**
 * A link to a page on a vassal site, through that site's hand-off: whoever is
 * signed in to Kith lands on it signed in there too. Signed out of Kith, or
 * already signed in there, they simply land on it. Any other link is as given.
 */
export function throughHandOff(url: string): string {
  let page: URL
  try {
    page = new URL(url)
  } catch {
    return url
  }
  for (const handOff of Object.values(HAND_OFF_SITES)) {
    const at = new URL(handOff)
    if (page.origin !== at.origin || page.pathname.startsWith(at.pathname)) continue
    const to = `${page.pathname}${page.search}${page.hash}`
    return `${handOff}?${new URLSearchParams({ from: 'kith', to })}`
  }
  return url
}
