import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { settlePoll } from '../../polls/settle.ts'
import { Id, body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'

/** Settle a date poll of a campaign you run: the post's Canonise and Apply, without a post. */
const settleRoute = createRoute({
  method: 'post',
  path: '/polls/{id}/settle',
  middleware: [writeGuard] as const,
  summary: 'Settle a date poll of a campaign you run: pick its date, or none of them',
  request: {
    params: Id,
    ...body(
      z.object({
        dateId: z.string().min(1).max(80).nullable().openapi({
          description: 'The date that wins. Null closes the poll and moves nothing.'
        })
      })
    )
  },
  responses: {
    200: json(z.object({ outcome: z.enum(['picked', 'kept']) }), 'Settled'),
    400: refusal('Not one of its dates'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a poll of a campaign you run'),
    409: refusal('It is settled already, or that date can’t win any more'),
    415: refusal('Not JSON')
  }
})

export function pollSettleRoutes(v1: OpenAPIHono<V1Env>): void {
  v1.openapi(settleRoute, async c => {
    const outcome = await settlePoll(c.env, {
      pollId: c.req.valid('param').id,
      dateId: c.req.valid('json').dateId,
      actor: c.get('userId')!,
      now: new Date()
    })
    switch (outcome) {
      case 'unknown':
        return refuse(c, 'not_found', 'You don’t run this poll, or it’s gone.')
      case 'no-date':
        return refuse(c, 'invalid', 'That isn’t one of its dates.')
      case 'already':
        return refuse(c, 'conflict', 'That poll is settled already.')
      case 'past':
        return refuse(c, 'conflict', 'That date has gone. Pick another.')
      case 'over':
        return refuse(
          c,
          'conflict',
          'That session is locked, played or called off, so it can’t move. Close the poll, and add another session if you want one.'
        )
      case 'started':
        return refuse(
          c,
          'conflict',
          'The campaign has its regular time already. Close the poll, and change the time in its settings.'
        )
      default:
        return c.json({ outcome }, 200)
    }
  })
}
