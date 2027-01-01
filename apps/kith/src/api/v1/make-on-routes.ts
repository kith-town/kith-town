import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { campaignToRun } from './table-routes.ts'
import { Id, body, json, refusal, refuse, waitUntilOf, writeGuard, type V1Env } from './http.ts'
import { makeOnToo } from '../../sites/making.ts'
import { SITE_IDS } from '../../sites/index.ts'

/**
 * A game site, by Kith's name for it. Any other is refused, but the published contract says only
 * that it is a string: a new site is then no new version of the kit.
 */
export const GameSiteId = z.enum(SITE_IDS).openapi({
  type: 'string',
  description: 'A game site Kith.town knows, by its name there: `duality-town`.'
})

/** A campaign made on a game site too: its page there, or why it isn't made there. */
export const AlsoMade = z.union([
  z.object({ site: GameSiteId, url: z.string() }),
  z.object({
    site: GameSiteId,
    refusal: z.string(),
    slow: z
      .literal(true)
      .optional()
      .openapi({ description: 'It is still being made there, and will be linked by itself.' })
  })
])

const makeOnRoute = createRoute({
  method: 'post',
  path: '/campaigns/{id}/sites',
  middleware: [writeGuard] as const,
  summary: 'Make a campaign you have here on a game site too, with your account there',
  description:
    'It is linked there to this one, its page there becomes one of its links, and its players get a seat there. A site that refuses, or can’t be reached, changes nothing here.',
  request: { params: Id, ...body(z.object({ site: GameSiteId }).strict()) },
  responses: {
    200: json(AlsoMade, 'Its page there, or why it isn’t made there'),
    400: refusal('Not a game site Kith.town knows'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a campaign you run'),
    409: refusal('Not its GM; or it is a test, has concluded or is on a game site already'),
    415: refusal('Not JSON')
  }
})

export function makeOnRoutes(v1: OpenAPIHono<V1Env>): void {
  v1.openapi(makeOnRoute, async c => {
    const userId = c.get('userId')!
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', 'You don’t run this campaign, or it’s gone.')
    const { site } = c.req.valid('json')
    const made = await makeOnToo(c.env, site, campaign.id, userId, waitUntilOf(c))
    if (made === 'making')
      return refuse(c, 'conflict', 'It is being made on a game site already. Give it a minute.')
    if (made === 'taken')
      return refuse(
        c,
        'conflict',
        'It can’t be made on a game site: only its GM can do that, for a campaign that is still going, isn’t a test and is on no game site yet.'
      )
    return c.json(made, 200)
  })
}
