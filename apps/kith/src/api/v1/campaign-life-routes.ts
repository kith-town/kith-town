import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { backOnRefused, changeBackOn } from '../../campaigns/break.ts'
import { IllegalTransition, transition } from '../../campaigns/lifecycle.ts'
import { materialiseHorizon } from '../../campaigns/materialise.ts'
import { DAY, NOT_YOURS, planOf, seatOnSites } from './campaign-routes.ts'
import { Id, body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { CampaignPlan } from './schemas.ts'
import { campaignToRun } from './table-routes.ts'

/** Where a campaign is in its life, for whoever runs it: resting it, bringing it back, concluding it. */
const STATE = z.enum(['FORMING', 'RUNNING', 'HIATUS', 'CONCLUDED'])
const STATUS_CHANGED =
  'The campaign’s status changed since you opened this page. Reload it, then try again.'

const transitionRoute = createRoute({
  method: 'post',
  path: '/campaigns/{id}/transition',
  middleware: [writeGuard] as const,
  summary: 'Move a campaign along its life: rest it, bring it back or conclude it',
  description:
    'A forming campaign starts by itself with its first regular session (a regular time, or a numbered session), which puts everybody signed up to it on its roster.',
  request: {
    params: Id,
    ...body(
      z
        .object({
          to: STATE,
          backOn: DAY.nullable().optional().openapi({
            description:
              'Only with HIATUS: the day it comes back by itself, in its own zone. `PUT /campaigns/{id}/back-on` changes it later.'
          })
        })
        .strict()
    )
  },
  responses: {
    200: json(
      z.object({ changed: z.boolean(), membersAdded: z.number().int(), plan: CampaignPlan }),
      'Where it is now, and whether that moved it'
    ),
    400: refusal('Not a state, or not a day it can come back'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a campaign you run'),
    409: refusal('It can’t go there from where it is'),
    415: refusal('Not JSON')
  }
})

const backOnRoute = createRoute({
  method: 'put',
  path: '/campaigns/{id}/back-on',
  middleware: [writeGuard] as const,
  summary: 'Change the day a break ends by itself',
  request: {
    params: Id,
    ...body(
      z
        .object({
          backOn: DAY.nullable().openapi({
            description: 'In its own zone. Null for when its GM brings it back.'
          })
        })
        .strict()
    )
  },
  responses: {
    200: json(z.object({ plan: CampaignPlan }), 'Saved'),
    400: refusal('Not a day it can come back'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a campaign you run'),
    409: refusal('It isn’t on a break'),
    415: refusal('Not JSON')
  }
})

export function campaignLifeRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(backOnRoute, async c => {
    const userId = c.get('userId')!
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    const { backOn } = c.req.valid('json')
    const refused = backOn ? await backOnRefused(c.env, campaign, backOn) : undefined
    if (refused) return refuse(c, 'invalid', refused)
    // Its break may have ended by itself since the page was opened: that starts no new one.
    if (!(await changeBackOn(c.env, campaign.id, backOn, userId)))
      return refuse(c, 'conflict', STATUS_CHANGED)
    const now = await planOf(c.env, campaign.id, userId)
    return now ? c.json({ plan: now }, 200) : refuse(c, 'not_found', NOT_YOURS)
  })

  v1.openapi(transitionRoute, async c => {
    const userId = c.get('userId')!
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    const { to, backOn } = c.req.valid('json')
    if (backOn !== undefined && to !== 'HIATUS')
      return refuse(c, 'invalid', 'Only a break has a day to come back.')
    const refused = backOn ? await backOnRefused(c.env, campaign, backOn) : undefined
    if (refused) return refuse(c, 'invalid', refused)
    try {
      const moved = await transition(c.env, campaign.id, to, userId, backOn ?? null)
      seatOnSites(c, campaign.id, moved.joined)
      // Its sessions now, rather than on the hour: whoever brought it back is looking for them.
      if (moved.changed && moved.to === 'RUNNING')
        // It has started whatever happens here: the hourly clock makes them if this can't.
        await materialiseHorizon(c.env, new Date(), campaign.id).catch((error: unknown) =>
          console.error('making the sessions of a campaign brought back', campaign.id, error)
        )
      const now = await planOf(c.env, campaign.id, userId)
      if (!now) return refuse(c, 'not_found', NOT_YOURS)
      return c.json({ changed: moved.changed, membersAdded: moved.membersAdded, plan: now }, 200)
    } catch (error) {
      if (error instanceof IllegalTransition) return refuse(c, 'conflict', STATUS_CHANGED)
      throw error
    }
  })
}
