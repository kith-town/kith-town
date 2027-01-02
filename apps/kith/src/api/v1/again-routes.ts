import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import {
  againOf,
  answerInvite,
  groupOf,
  isItsGm,
  nextName,
  playAgain,
  siteOfCampaign
} from '../../campaigns/again.ts'
import { INVITE_REFUSALS } from '../../campaigns/invites.ts'
import { InvalidCampaign } from '../../campaigns/write.ts'
import { makeOnAsWell } from '../../sites/making.ts'
import { Id, body, json, refusal, refuse, waitUntilOf, writeGuard, type V1Env } from './http.ts'
import { AlsoMade } from './make-on-routes.ts'
import { Person } from './schemas.ts'
import { campaignToRun } from './table-routes.ts'

/** Playing again with a concluded campaign's group, and the answer to an invite by name. */
const offerRoute = createRoute({
  method: 'get',
  path: '/campaigns/{id}/again',
  summary: 'Who you could play again with, for a concluded campaign you GM',
  request: { params: Id },
  responses: {
    200: json(
      z
        .object({
          name: z.string().openapi({ description: 'A name to start from.' }),
          people: z
            .array(
              Person.extend({
                gm: z
                  .boolean()
                  .openapi({ description: 'A GM of it, and of the next one if they join.' })
              })
            )
            .openapi({ description: 'Everybody else in it, whom you may invite.' }),
          again: z
            .object({ id: z.string(), name: z.string() })
            .nullable()
            .openapi({ description: 'The campaign you made to play again. Null before you have.' })
        })
        .openapi('PlayAgain'),
      'Its group'
    ),
    401: refusal('Not signed in'),
    404: refusal('Not a concluded campaign you GM')
  }
})

const againRoute = createRoute({
  method: 'post',
  path: '/campaigns/{id}/again',
  middleware: [writeGuard] as const,
  summary: 'Make a new campaign to play again with a concluded one’s group, and invite them',
  description:
    'It starts forming, with the old one’s settings and you as its GM, and on the same game site. Each player you pick says yes or not this time from their Inbox. Lines and veils are never copied.',
  request: {
    params: Id,
    ...body(
      z
        .object({
          name: z.string().trim().min(1).max(100),
          people: z
            .array(z.string().max(80))
            .max(200)
            .openapi({ description: 'Whom to invite. Anybody who wasn’t in it is left out.' })
        })
        .strict()
    )
  },
  responses: {
    201: json(
      z.object({
        id: z.string().openapi({ description: 'Its address: /campaigns/{id}.' }),
        also: AlsoMade.optional()
      }),
      'Made, or made before'
    ),
    400: refusal('No name, or a name already taken'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a concluded campaign you GM'),
    415: refusal('Not JSON')
  }
})

const invitationRoute = createRoute({
  method: 'put',
  path: '/campaigns/{id}/invitation',
  middleware: [writeGuard] as const,
  summary: 'Join a campaign its GM invited you to by name, or say not this time',
  request: { params: Id, ...body(z.object({ answer: z.enum(['join', 'decline']) }).strict()) },
  responses: {
    200: json(
      z.object({ place: z.enum(['in', 'waitlisted', 'declined']) }),
      'Where that leaves you'
    ),
    400: refusal('Not an answer'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('No invite waiting on you'),
    409: refusal('It is full, or over'),
    415: refusal('Not JSON')
  }
})

const NOT_YOURS = 'That isn’t a concluded campaign you GM.'

export function againRoutes(v1: OpenAPIHono<V1Env>): void {
  /** A concluded campaign this person is the GM of: its circle's GM may run it, but it isn't their group. */
  const concluded = async (
    env: V1Env['Bindings'],
    id: string,
    userId: V1Env['Variables']['userId']
  ) => {
    const campaign = await campaignToRun(env, id, userId)
    return userId && campaign?.state === 'CONCLUDED' && (await isItsGm(env, id, userId))
      ? campaign
      : undefined
  }

  v1.openapi(offerRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const from = await concluded(c.env, c.req.valid('param').id, userId)
    if (!from) return refuse(c, 'not_found', NOT_YOURS)
    const [people, again] = await Promise.all([
      groupOf(c.env, from.id, userId),
      againOf(c.env, from.id, userId)
    ])
    return c.json({ name: nextName(from.name), people, again }, 200)
  })

  v1.openapi(againRoute, async c => {
    const userId = c.get('userId')!
    const from = await concluded(c.env, c.req.valid('param').id, userId)
    if (!from) return refuse(c, 'not_found', NOT_YOURS)
    try {
      const { id, already } = await playAgain(c.env, from, userId, c.req.valid('json'))
      const site = already ? null : await siteOfCampaign(c.env, from.id)
      if (site === null) return c.json({ id }, 201)
      return c.json({ id, also: await makeOnAsWell(c.env, site, id, userId, waitUntilOf(c)) }, 201)
    } catch (error) {
      if (error instanceof InvalidCampaign) return refuse(c, 'invalid', error.message)
      throw error
    }
  })

  v1.openapi(invitationRoute, async c => {
    const { id } = c.req.valid('param')
    const done = await answerInvite(c.env, id, c.get('userId')!, c.req.valid('json').answer)
    if (done === undefined)
      return refuse(c, 'not_found', 'That invite was already answered, or it’s gone.')
    if (done === 'declined') return c.json({ place: done }, 200)
    if (!done.ok) return refuse(c, 'conflict', INVITE_REFUSALS[done.why])
    return c.json({ place: done.outcome === 'waitlisted' ? 'waitlisted' : 'in' }, 200)
  })
}
