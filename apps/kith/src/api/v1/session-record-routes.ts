import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { rewriteRecap, waiveRecap } from '../../logs/no-recap.ts'
import { normaliseLogBody } from '../../logs/session-log.ts'
import { Id, body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { NOT_YOURS, sessionToRun } from './session-routes.ts'

/** What a played session's record says: who came, and what was written about it. */
const cameRoute = createRoute({
  method: 'post',
  path: '/sessions/{id}/came',
  middleware: [writeGuard] as const,
  summary: 'Say whether somebody came to a played session you run',
  request: {
    params: Id,
    ...body(
      z
        .object({
          userId: z.string().min(1).max(100),
          came: z
            .boolean()
            .nullable()
            .openapi({ description: 'Null: nothing is written down about them.' })
        })
        .strict()
    )
  },
  responses: {
    200: json(z.object({ came: z.boolean().nullable() }), 'Written down'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a session you run, or nobody on it'),
    409: refusal('It hasn’t been played'),
    415: refusal('Not JSON')
  }
})

const rewriteRoute = createRoute({
  method: 'put',
  path: '/sessions/{id}/recap/{logId}',
  middleware: [writeGuard] as const,
  summary: 'Change a recap you wrote. What was posted in Discord stays as it was',
  request: {
    params: Id.extend({ logId: z.coerce.number().int().positive() }),
    ...body(z.object({ body: z.string().max(4000) }).strict())
  },
  responses: {
    200: json(z.object({ body: z.string() }), 'Changed'),
    400: refusal('Nothing to write down'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a recap you wrote'),
    409: refusal('It is still being posted in Discord'),
    415: refusal('Not JSON')
  }
})

const noRecapRoute = createRoute({
  method: 'put',
  path: '/sessions/{id}/no-recap',
  middleware: [writeGuard] as const,
  summary: 'There won’t be a recap of a session you ran: the Inbox stops asking for one',
  request: { params: Id, ...body(z.object({}).strict()) },
  responses: {
    200: json(z.object({ asked: z.literal(false) }), 'Not asked for'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a session you ran'),
    415: refusal('Not JSON')
  }
})

export function sessionRecordRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(cameRoute, async c => {
    const { id } = c.req.valid('param')
    const { userId, came } = c.req.valid('json')
    if (!(await sessionToRun(c.env, id, c.get('userId')))) return refuse(c, 'not_found', NOT_YOURS)
    const lock = c.env.SESSION_LOCK.get(c.env.SESSION_LOCK.idFromName(id))
    const outcome = await lock.markCame({ sessionId: id, userId: userId as never, came })
    if (outcome === 'not-played')
      return refuse(c, 'conflict', 'That session hasn’t been played, or never happened.')
    if (outcome === 'nobody')
      return refuse(c, 'not_found', 'They weren’t on that session’s roster.')
    return c.json({ came }, 200)
  })

  v1.openapi(rewriteRoute, async c => {
    const { id, logId } = c.req.valid('param')
    const outcome = await rewriteRecap(c.env, {
      sessionId: id,
      logId,
      author: c.get('userId')!,
      body: normaliseLogBody(c.req.valid('json').body)
    })
    if (outcome.outcome === 'written') return c.json({ body: outcome.body }, 200)
    if (outcome.outcome === 'nothing-written') return refuse(c, 'invalid', 'Nothing to write down.')
    if (outcome.outcome === 'going-out')
      return refuse(
        c,
        'conflict',
        'Discord has only part of it, and the rest is still being sent. You can change it once that’s done. If Discord keeps refusing it, that can take two days.'
      )
    return refuse(c, 'not_found', 'You didn’t write this recap, or it’s gone.')
  })

  v1.openapi(noRecapRoute, async c => {
    if (!(await waiveRecap(c.env, c.req.valid('param').id, c.get('userId')!)))
      return refuse(c, 'not_found', 'This session isn’t yours to see, or it’s gone.')
    return c.json({ asked: false as const }, 200)
  })
}
