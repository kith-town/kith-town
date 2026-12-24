import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import type { Env } from '../../env.ts'
import {
  CONDUCT_MAX,
  campaignConductOf,
  conductOf,
  conductWherePlaying,
  putCampaignConduct,
  putConduct
} from '../../hub/conduct.ts'
import { listingFor } from '../../hub/listings.ts'
import type { PersonId } from '../../people.ts'
import { Id, body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { campaignToRun } from './table-routes.ts'
import { siteViewer } from './viewer.ts'

/**
 * Codes of conduct (`src/hub/conduct.ts`): your own, which every campaign you
 * GM shows, and a campaign's own. Read signed in, as the site-wide one was.
 */
const Conduct = {
  campaign: z.string().nullable().openapi({ description: 'The campaign’s own. Markdown.' }),
  gms: z
    .array(z.object({ id: z.string(), name: z.string(), body: z.string() }))
    .openapi({ description: 'Its GMs’ own, each for every campaign they run. Markdown.' })
}
const CampaignConduct = z.object(Conduct).openapi('CampaignConduct')
const YourConduct = z
  .object({
    yours: z.string().nullable().openapi({ description: 'Yours. Markdown.' }),
    playing: z.array(z.object({ slug: z.string(), name: z.string(), ...Conduct }))
  })
  .openapi('YourConduct')

/** What is sent to write one: nothing in it takes it away. */
const NewConduct = z.object({
  body: z
    .string()
    .trim()
    .max(CONDUCT_MAX)
    .nullable()
    .openapi({ description: 'Markdown. Null or empty takes it away.' })
})

const Writes = {
  400: refusal('Too long'),
  401: refusal('Not signed in'),
  403: refusal('Not sent from Kith.town'),
  415: refusal('Not JSON')
}

const yoursRoute = createRoute({
  method: 'get',
  path: '/me/conduct',
  summary: 'Your code of conduct, and those of the campaigns you play in',
  responses: { 200: json(YourConduct, 'Them'), 401: refusal('Not signed in') }
})

const putYoursRoute = createRoute({
  method: 'put',
  path: '/me/conduct',
  middleware: [writeGuard] as const,
  summary: 'Write your code of conduct, which every campaign you GM shows',
  request: { ...body(NewConduct) },
  responses: { 200: json(YourConduct, 'Them now'), ...Writes }
})

const homeRoute = createRoute({
  method: 'get',
  path: '/homes/{slug}/conduct',
  summary: 'The codes of conduct of a campaign you can see: its own, and its GMs’',
  request: { params: z.object({ slug: z.string().min(1).max(80) }) },
  responses: {
    200: json(CampaignConduct, 'Them'),
    401: refusal('Not signed in'),
    404: refusal('Not a campaign you can see')
  }
})

const putCampaignRoute = createRoute({
  method: 'put',
  path: '/campaigns/{id}/conduct',
  middleware: [writeGuard] as const,
  summary: 'Write a campaign’s own code of conduct, for whoever runs it',
  request: { params: Id, ...body(NewConduct) },
  responses: {
    200: json(CampaignConduct, 'Them now'),
    ...Writes,
    404: refusal('Not a campaign you run')
  }
})

const yoursNow = async (env: Env, userId: PersonId) => {
  const [yours, playing] = await Promise.all([
    conductOf(env, userId),
    siteViewer(env, userId).then(viewer => conductWherePlaying(env, viewer))
  ])
  return { yours, playing }
}

export function conductRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(yoursRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json(await yoursNow(c.env, userId), 200)
  })

  v1.openapi(putYoursRoute, async c => {
    const userId = c.get('userId')!
    await putConduct(c.env, userId, c.req.valid('json').body || null)
    return c.json(await yoursNow(c.env, userId), 200)
  })

  v1.openapi(homeRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const { slug } = c.req.valid('param')
    // Its GMs write it, a hidden campaign's too, whose page may be its circle's GM's alone.
    const seen =
      (await listingFor(c.env, 'campaign', slug, await siteViewer(c.env, userId))) ??
      (await campaignToRun(c.env, slug, userId))
    if (!seen) return refuse(c, 'not_found', 'This campaign isn’t yours to see, or it’s gone.')
    return c.json(await campaignConductOf(c.env, slug), 200)
  })

  v1.openapi(putCampaignRoute, async c => {
    const userId = c.get('userId')!
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', 'You don’t run this campaign, or it’s gone.')
    await putCampaignConduct(c.env, campaign.id, c.req.valid('json').body || null, userId)
    return c.json(await campaignConductOf(c.env, campaign.id), 200)
  })
}
