import type { PersonId } from '../people.ts'
import type { Context } from 'hono'
import type { Env } from '../env.ts'
import { directoryCampaign } from '../api/v1/site.ts'

/**
 * `/embed/<campaign>`: a campaign's card, for anybody to put on their own site
 * in an iframe. It is the site's `embed.html` (web/src/embed.ts draws the card)
 * with the campaign's public directory entry written into it, so the frame
 * asks Kith for nothing else.
 *
 * It shows exactly what `/api/v1/directory/campaigns/<campaign>` does, read
 * as a stranger whatever cookie comes along (src/hub/public-campaigns.ts): a
 * members-only, test, paused or finished campaign has no card, and the card
 * names no people. Any site may frame it; it is cached like the directory.
 */
export async function embedCard(
  c: Context<{ Bindings: Env; Variables: { userId: PersonId } }>,
  slug: string
): Promise<Response> {
  const here = new URL(c.req.url).origin
  const campaign = await directoryCampaign(c.env, here, slug)
  if (!campaign) {
    return new Response('Kith.town shows no campaign here to the public.', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=60'
      }
    })
  }
  // Asked for as /embed: the assets answer a .html path with a redirect to it.
  const page = await c.env.ASSETS.fetch(new Request(new URL('/embed', here)))
  if (!page.ok) return new Response('The card page is missing.', { status: 500 })
  // `<` escaped, so no text in the campaign can close the script it sits in.
  const json = JSON.stringify(campaign).replace(/</g, '\\u003c')
  const filled = new HTMLRewriter()
    .on('script#campaign', {
      element(element) {
        element.setInnerContent(json, { html: true })
      }
    })
    .on('title', {
      element(element) {
        element.setInnerContent(`${campaign.name} on Kith.town`)
      }
    })
    .transform(page)
  // Headers of its own, not the asset's: the asset's ETag would stand for every
  // campaign's card and outlive any change to one.
  return new Response(filled.body, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'Content-Security-Policy': 'frame-ancestors *'
    }
  })
}
