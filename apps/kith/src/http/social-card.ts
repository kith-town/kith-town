import type { Env } from '../env.ts'
import { socialCard, type SocialCard } from '../hub/social-card.ts'
import { CARD_CUT, servedCut } from '../cms/media-cuts.ts'
import { ORIGIN } from '../origins.ts'

/**
 * A game's link preview (src/hub/social-card.ts), written into the page its
 * URLs load. web/index.html carries Kith's own card; a public game's pages
 * swap in the game's, a circle's its name, and every other page keeps Kith's.
 * About and Privacy are written with theirs at build (web/vite.config.ts).
 *
 * Crawlers (Discordbot, Slackbot, iMessage, Twitterbot) read only the HTML the
 * page arrives with, so this has to be there from the first byte: the app
 * setting tags once it boots is never seen.
 */

/** The card of a campaign or circle with no art Kith can use (public/og-campaign.png): the sign and a lit table, none of the front page's words. */
export const KITH_CARD = '/og-campaign.png'

export async function withSocialCard(
  env: Env,
  site: Response,
  slug: string,
  url: URL,
  cardOf: (env: Env, slug: string) => Promise<SocialCard | undefined> = socialCard
): Promise<Response> {
  let card: SocialCard | undefined
  try {
    card = await cardOf(env, slug)
  } catch (error) {
    // A preview is never worth a broken page: Kith's own card stands.
    console.error('social card failed', slug, error)
  }
  return card ? rewrite(site, card, url) : site
}

/** A page's title in the tab: "The Rust Road · Kith.town", as the app writes it (web/src/title.ts). */
export const tabTitle = (name: string): string =>
  name === 'Kith.town' ? name : `${name} · Kith.town`

export function cardImageUrl(card: SocialCard, origin: string): string {
  if (!card.image) return new URL(KITH_CARD, origin).href
  if ('url' in card.image) return card.image.url
  return new URL(`/media/${card.image.key}/card`, origin).href
}

function rewrite(site: Response, card: SocialCard, url: URL): Response {
  const page = new URL(url.pathname, url.origin).href
  const image = cardImageUrl(card, url.origin)
  const description = card.description ?? ''
  const sized = card.image === null || 'key' in card.image
  const set = (content: string) => ({
    element: (el: Element) => void el.setAttribute('content', content)
  })
  const drop = { element: (el: Element) => void el.remove() }

  let r = new HTMLRewriter()
    .on('title', { element: el => void el.setInnerContent(tabTitle(card.title)) })
    .on('meta[property="og:type"]', set('article'))
    .on('meta[property="og:url"]', set(page))
    .on('link[rel="canonical"]', {
      // kith.town's, also where the page is asked for at the Worker's workers.dev address.
      element: el => void el.setAttribute('href', `${ORIGIN}${url.pathname.replace(/\/$/, '')}`)
    })
    .on('meta[property="og:title"]', set(card.title))
    .on('meta[name="twitter:title"]', set(card.title))
    .on('meta[property="og:image"]', set(image))
    .on('meta[name="twitter:image"]', set(image))
    .on('meta[property="og:image:alt"]', set(card.title))
  // An outside image is whatever size it is.
  if (!sized)
    r = r.on('meta[property="og:image:width"]', drop).on('meta[property="og:image:height"]', drop)
  // No description of its own: say nothing rather than Kith's.
  for (const sel of [
    'meta[name="description"]',
    'meta[property="og:description"]',
    'meta[name="twitter:description"]'
  ]) {
    r = r.on(sel, description ? set(description) : drop)
  }
  return r.transform(site)
}

/** `/media/<key>/card`: an uploaded image's preview cut, made when it was uploaded. */
export function cardImage(env: Env, request: Request, key: string): Promise<Response> {
  return servedCut(env, request, key, CARD_CUT, KITH_CARD)
}
