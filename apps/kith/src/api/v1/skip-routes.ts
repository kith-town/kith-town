import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import type { Context } from 'hono'
import { sessionsIn, SKIP_REFUSED, skipDates, type SkipRefusal } from '../../sessions/skip.ts'
import { DAY, NOT_YOURS, planOf } from './campaign-routes.ts'
import { Id, body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { CampaignPlan } from './schemas.ts'
import { campaignToRun } from './table-routes.ts'

/** Skipping a range of dates at once, for whoever runs the campaign: what falls on them, then calling it off. */
const Skipping = z
  .array(
    z.object({
      sessionId: z.string().nullable().openapi({
        description: 'Null for a regular session that isn’t made yet.'
      }),
      name: z.string(),
      startsAt: z.number().int()
    })
  )
  .openapi({ description: 'Soonest first.' })

const skipAskRoute = createRoute({
  method: 'get',
  path: '/campaigns/{id}/skip',
  summary: 'The sessions of a campaign you run that skipping these dates would call off',
  request: { params: Id, query: z.object({ from: DAY, until: DAY }) },
  responses: {
    200: json(z.object({ sessions: Skipping }), 'What falls on them'),
    400: refusal('Not dates to come within a year'),
    401: refusal('Not signed in'),
    404: refusal('Not a campaign you run'),
    409: refusal('The campaign isn’t running')
  }
})

const skipRoute = createRoute({
  method: 'post',
  path: '/campaigns/{id}/skip',
  middleware: [writeGuard] as const,
  summary: 'Skip a range of dates: call off every session of a campaign you run that falls on them',
  description:
    'Both days are in the range, on the campaign’s own clock. A regular session too far ahead to be made yet is called off too, and each can go back on.',
  request: { params: Id, ...body(z.object({ from: DAY, until: DAY }).strict()) },
  responses: {
    200: json(z.object({ off: Skipping, plan: CampaignPlan }), 'What was called off'),
    400: refusal('Not dates to come within a year'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a campaign you run'),
    409: refusal('The campaign isn’t running, or its regular time has just changed'),
    415: refusal('Not JSON')
  }
})

const cantSkip = (c: Context<V1Env>, why: SkipRefusal) =>
  refuse(
    c,
    why === 'not-running' || why === 'forming' || why === 'changed' ? 'conflict' : 'invalid',
    SKIP_REFUSED[why]
  )

export function skipRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(skipAskRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    const sessions = await sessionsIn(c.env, campaign, c.req.valid('query'))
    return typeof sessions === 'string' ? cantSkip(c, sessions) : c.json({ sessions }, 200)
  })

  v1.openapi(skipRoute, async c => {
    const userId = c.get('userId')!
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    const off = await skipDates(c.env, campaign, c.req.valid('json'), userId)
    if (typeof off === 'string') return cantSkip(c, off)
    const now = await planOf(c.env, campaign.id, userId)
    return now ? c.json({ off, plan: now }, 200) : refuse(c, 'not_found', NOT_YOURS)
  })
}
