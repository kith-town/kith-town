import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { leaveTable } from '../../campaigns/leave.ts'
import { Id, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'

/**
 * A player gives up their seat at a table, on kith.town. They come off the game sites linked
 * to it with its next copy, and nothing seats them again until an invite, or whoever runs it, does.
 */
const leaveRoute = createRoute({
  method: 'post',
  path: '/campaigns/{id}/leave',
  middleware: [writeGuard] as const,
  summary: 'Give up your player’s seat in a campaign, here and on the game sites linked to it',
  request: { params: Id },
  responses: {
    200: json(z.object({ ok: z.literal(true) }), 'Off it'),
    400: refusal('A malformed request'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith'),
    404: refusal('No such campaign, or you hold no seat in it'),
    409: refusal('You run it, or it has ended'),
    415: refusal('Not JSON')
  }
})

const NOT_THERE = 'You have no seat in a campaign here by that name.'

export function leaveRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(leaveRoute, async c => {
    const userId = c.get('userId')!
    switch (await leaveTable(c.env, c.req.valid('param').id, userId, { actor: userId })) {
      case 'runs':
        return refuse(c, 'conflict', 'You run this campaign, so you can’t leave it as a player.')
      case 'ended':
        return refuse(c, 'conflict', 'That campaign has ended. Its roster stays as it was.')
      case 'not-there':
        return refuse(c, 'not_found', NOT_THERE)
      case 'left':
        return c.json({ ok: true as const }, 200)
    }
  })
}
