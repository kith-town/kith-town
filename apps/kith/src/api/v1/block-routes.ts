import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { currentPerson } from '../../db/users.ts'
import { REPORT_REFUSAL, reportCampaign } from '../../feedback.ts'
import { block, blockedBy, unblock } from '../../hub/blocks.ts'
import { listingFor } from '../../hub/listings.ts'
import { REPORT_MAX } from '../../report-max.ts'
import { body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { Person } from './schemas.ts'
import { siteViewer } from './viewer.ts'

/**
 * Blocking a person (`src/hub/blocks.ts`) and reporting a campaign (`src/feedback.ts`). On
 * kith.town only (`src/api/doors.ts`), and each is private to whoever does it.
 */
const Blocked = z
  .object({
    blocked: z.array(
      z.object({
        person: Person,
        together: z
          .array(z.object({ id: z.string(), name: z.string() }))
          .openapi({ description: 'Campaigns you are both in still: a block leaves them alone.' })
      })
    )
  })
  .openapi('Blocked')

const Other = z.object({ userId: z.string().min(1).max(80) })
const Writes = {
  401: refusal('Not signed in'),
  403: refusal('Not sent from Kith.town'),
  415: refusal('Not JSON')
}

const listRoute = createRoute({
  method: 'get',
  path: '/me/blocks',
  summary: 'Who you blocked',
  responses: { 200: json(Blocked, 'Them, the latest first'), 401: refusal('Not signed in') }
})

const blockRoute = createRoute({
  method: 'put',
  path: '/me/blocks/{userId}',
  middleware: [writeGuard] as const,
  summary: 'Block somebody: neither of you sees or joins campaigns the other runs',
  description: 'They are never told. Campaigns you are both in already stay as they are.',
  request: { params: Other },
  responses: {
    200: json(Blocked, 'Who you blocked now'),
    400: refusal('That is you'),
    ...Writes,
    404: refusal('Nobody you have come across')
  }
})

const unblockRoute = createRoute({
  method: 'delete',
  path: '/me/blocks/{userId}',
  middleware: [writeGuard] as const,
  summary: 'Unblock somebody',
  request: { params: Other },
  responses: {
    200: json(Blocked, 'Who you blocked now'),
    400: refusal('A malformed id'),
    ...Writes
  }
})

const reportRoute = createRoute({
  method: 'post',
  path: '/homes/{slug}/report',
  middleware: [writeGuard] as const,
  summary:
    'Report a campaign you can see to whoever runs Kith.town, with your name; its GM isn’t told',
  request: {
    params: z.object({ slug: z.string().min(1).max(80) }),
    ...body(z.object({ text: z.string().max(REPORT_MAX) }))
  },
  responses: {
    200: json(z.object({ ok: z.literal(true) }), 'Taken; sent within the hour'),
    400: refusal('Too short or too long'),
    ...Writes,
    404: refusal('Not a campaign you can see'),
    429: refusal('Five today already')
  }
})

export function blockRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(listRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json({ blocked: await blockedBy(c.env, userId) }, 200)
  })

  v1.openapi(blockRoute, async c => {
    const userId = c.get('userId')!
    const did = await block(c.env, userId, await currentPerson(c.env, c.req.valid('param').userId))
    if (did === 'self') return refuse(c, 'invalid', 'That’s you.')
    if (did === 'unknown') return refuse(c, 'not_found', 'Kith.town can’t find them.')
    return c.json({ blocked: await blockedBy(c.env, userId) }, 200)
  })

  v1.openapi(unblockRoute, async c => {
    const userId = c.get('userId')!
    await unblock(c.env, userId, await currentPerson(c.env, c.req.valid('param').userId))
    return c.json({ blocked: await blockedBy(c.env, userId) }, 200)
  })

  v1.openapi(reportRoute, async c => {
    const userId = c.get('userId')!
    const { slug } = c.req.valid('param')
    const seen = await listingFor(c.env, 'campaign', slug, await siteViewer(c.env, userId))
    if (!seen) return refuse(c, 'not_found', 'This campaign isn’t yours to see, or it’s gone.')
    const why = await reportCampaign(c.env, seen, userId, c.req.valid('json').text)
    if (why === 'limit') return refuse(c, 'rate_limited', REPORT_REFUSAL.limit)
    if (why !== null) return refuse(c, 'invalid', REPORT_REFUSAL[why])
    return c.json({ ok: true as const }, 200)
  })
}
