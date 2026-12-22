import type { PersonId } from '../../people.ts'
import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { eq } from 'drizzle-orm'
import { db, schema } from '../../db/index.ts'
import { isTimeZone } from '../../db/settings.ts'
import type { Env } from '../../env.ts'
import { circlePeople } from '../../hub/circle-people.ts'
import { canAct } from '../../hub/visibility.ts'
import { Id, body, json, origin, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import {
  MAX_OWNED_CIRCLES,
  connectUrl,
  issueConnectState,
  makeCircle
} from '../../circles/connect.ts'
import { circleFor } from './me.ts'
import { CircleStagingRefused, setCircleStaging } from '../../projection/staging.ts'
import { Circle, CircleOrganisers, CirclePeople } from './schemas.ts'

/**
 * The dashboard's Circle page: a circle's GM and its people. Only its GM
 * (`canAct`, asked afresh every time) reads them; anybody else is told there
 * is no such circle, as on every other read.
 */
const peopleRoute = createRoute({
  method: 'get',
  path: '/circles/{id}/people',
  summary: 'The GM of one of the circles you run, and everybody in its campaigns',
  request: { params: Id },
  responses: {
    200: json(CirclePeople, 'Its people'),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    404: refusal('Not a circle you run')
  }
})

/** Kept for old clients: Kith has only GM and player now, so nobody is added or taken off. */
const OrganiserParams = z.object({
  id: z.string().min(1).max(80),
  userId: z.string().min(1).max(80)
})

const organisersRoute = createRoute({
  method: 'get',
  path: '/circles/{id}/organisers',
  deprecated: true,
  summary: 'Deprecated: read /circles/{id}/people. Its GM, with nobody beside them',
  request: { params: Id },
  responses: {
    200: json(CircleOrganisers, 'Its GM, an empty organiser list, and its people as candidates'),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    404: refusal('Not a circle you run')
  }
})

const organiserChangeResponses = {
  400: refusal('A malformed id'),
  401: refusal('Not signed in'),
  403: refusal('Not sent from Kith.town'),
  404: refusal('Not a circle you run'),
  409: refusal('Kith.town has only GM and player, so there is nobody to add or take off')
} as const

const addRoute = createRoute({
  method: 'put',
  path: '/circles/{id}/organisers/{userId}',
  middleware: [writeGuard] as const,
  deprecated: true,
  summary: 'Deprecated: always refused, since a circle is run by its GM alone',
  request: { params: OrganiserParams },
  responses: organiserChangeResponses
})

const removeRoute = createRoute({
  method: 'delete',
  path: '/circles/{id}/organisers/{userId}',
  middleware: [writeGuard] as const,
  deprecated: true,
  summary: 'Deprecated: always refused, since a circle is run by its GM alone',
  request: { params: OrganiserParams },
  responses: organiserChangeResponses
})

const ONE_GM = 'Kith.town has only GM and player: a circle is run by its GM.'

const stagingRoute = createRoute({
  method: 'put',
  path: '/circles/{id}/staging',
  middleware: [writeGuard] as const,
  summary:
    'Make a circle you run a test circle, or a real one again, before any of its campaigns has anything scheduled',
  request: { params: Id, ...body(z.object({ staging: z.boolean() }).strict()) },
  responses: {
    200: json(z.object({ staging: z.boolean() }), 'What it is now'),
    400: refusal('Not an answer, or a malformed id'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a circle you run'),
    409: refusal('Kith.town’s own circle, or one whose campaigns already have something scheduled'),
    415: refusal('Not JSON')
  }
})

const makeRoute = createRoute({
  method: 'post',
  path: '/circles',
  middleware: [writeGuard] as const,
  summary: 'Start a circle, owned by you, with no Discord server yet',
  request: {
    ...body(
      z
        .object({
          name: z.string().trim().min(1).max(80),
          timezone: z.string().max(80).optional().openapi({
            description:
              'An IANA zone, the circle’s clock: the one you are in. One Kith.town doesn’t know is left unset.'
          })
        })
        .strict()
    )
  },
  responses: {
    201: json(Circle, 'The new circle'),
    400: refusal('No name, or one too long'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    409: refusal(`You own ${MAX_OWNED_CIRCLES} circles already`),
    415: refusal('Not JSON')
  }
})

const connectRoute = createRoute({
  method: 'get',
  path: '/circles/{id}/connect',
  summary:
    'Where to add Kith.town’s bot to your Discord server, for a circle you run that has none yet; kith.town only',
  request: { params: Id },
  responses: {
    200: json(
      z.object({ url: z.string().url() }),
      'Discord’s page for adding the bot, good for ten minutes'
    ),
    401: refusal('Not signed in'),
    404: refusal('Not a circle you run'),
    409: refusal('It has a server already')
  }
})

/** The circle's id, when this person may run it. A failed Discord lookup is a refusal, never a 500. */
export async function circleToRun(
  env: Env,
  id: string,
  userId: PersonId | undefined
): Promise<string | undefined> {
  if (!userId) return undefined
  const circle = await db(env)
    .select({ id: schema.circles.id })
    .from(schema.circles)
    .where(eq(schema.circles.id, id))
    .get()
  if (!circle) return undefined
  const may = await canAct(env, userId, { circleId: circle.id }).catch((error: unknown) => {
    console.error('circleToRun: canAct failed', circle.id, error)
    return false
  })
  return may ? circle.id : undefined
}

const NOT_YOURS = 'Kith.town has no circle here that you run.'

export function circleRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(makeRoute, async c => {
    const userId = c.get('userId')!
    const { name, timezone } = c.req.valid('json')
    // A browser may know a zone this runtime doesn't yet: no reason not to start the circle.
    const known = timezone && isTimeZone(timezone) ? timezone : undefined
    const made = await makeCircle(c.env, userId, name, known)
    if (!made.ok && made.reason === 'unknown') return refuse(c, 'unauthenticated', 'Sign in first.')
    if (!made.ok) return refuse(c, 'conflict', `You own ${MAX_OWNED_CIRCLES} circles already.`)
    const circle = await circleFor(c.env, made.id, userId)
    return circle ? c.json(circle, 201) : refuse(c, 'unauthenticated', 'Sign in first.')
  })

  v1.openapi(connectRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const circleId = await circleToRun(c.env, c.req.valid('param').id, userId)
    if (!circleId) return refuse(c, 'not_found', NOT_YOURS)
    const row = await db(c.env)
      .select({ guildId: schema.circles.guildId })
      .from(schema.circles)
      .where(eq(schema.circles.id, circleId))
      .get()
    if (row?.guildId) return refuse(c, 'conflict', 'That circle has its Discord server already.')
    const state = await issueConnectState(c.env, circleId, userId, new Date())
    return c.json({ url: connectUrl(c.env, origin(c), state) }, 200)
  })

  v1.openapi(peopleRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const circleId = await circleToRun(c.env, c.req.valid('param').id, userId)
    if (!circleId) return refuse(c, 'not_found', NOT_YOURS)
    return c.json(await circlePeople(c.env, circleId), 200)
  })

  v1.openapi(organisersRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const circleId = await circleToRun(c.env, c.req.valid('param').id, userId)
    if (!circleId) return refuse(c, 'not_found', NOT_YOURS)
    const { owner, people } = await circlePeople(c.env, circleId)
    return c.json({ owner, organisers: [], candidates: people, role: false }, 200)
  })

  for (const route of [addRoute, removeRoute]) {
    v1.openapi(route, async c => {
      const userId = c.get('userId')!
      const circleId = await circleToRun(c.env, c.req.valid('param').id, userId)
      if (!circleId) return refuse(c, 'not_found', NOT_YOURS)
      return refuse(c, 'conflict', ONE_GM)
    })
  }

  v1.openapi(stagingRoute, async c => {
    const userId = c.get('userId')!
    const circleId = await circleToRun(c.env, c.req.valid('param').id, userId)
    if (!circleId) return refuse(c, 'not_found', NOT_YOURS)
    const { staging } = c.req.valid('json')
    try {
      await setCircleStaging(c.env, circleId, staging, userId)
    } catch (error) {
      if (error instanceof CircleStagingRefused) return refuse(c, 'conflict', error.message)
      throw error
    }
    return c.json({ staging }, 200)
  })
}
