import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import type { Context } from 'hono'
import { eq } from 'drizzle-orm'
import { circleOf } from '../../circles/index.ts'
import { GameExists, type GameInput, InvalidGame, putGame } from '../../campaigns/roster-write.ts'
import { InvalidCampaign, createCampaign } from '../../campaigns/write.ts'
import { deleteGame, gameRows } from '../../console/games.ts'
import { db, schema } from '../../db/index.ts'
import type { Env } from '../../env.ts'
import { Id, body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { CircleGame } from './schemas.ts'
import { alsoMakeOn, SITE_IDS } from '../../sites.ts'
import { circleIsStaging } from '../../projection/staging.ts'
import { circleToRun } from './circle-routes.ts'

/**
 * What whoever runs a circle makes in it: a new table, and the circle's games.
 * Both are the console's own functions, now told which circle (the console
 * only ever wrote `HOME_CIRCLE`'s). Who may is `canAct` on the circle, asked
 * afresh; anybody else is told there is no such circle.
 */
const GameParams = z.object({ id: z.string().min(1).max(80), gameId: z.string().min(1).max(80) })
const count = (max: number) => z.number().int().min(1).max(max).nullable().optional()
const GameBody = z
  .object({
    name: z.string().trim().min(1).max(100),
    minPlayers: count(100),
    maxPlayers: count(100),
    defaultDurationMinutes: count(24 * 60),
    staging: z
      .boolean()
      .optional()
      .openapi({ description: 'A test game. Only before any campaign plays it.' })
  })
  .strict()
const Games = z.object({ games: z.array(CircleGame) })

const makeTableRoute = createRoute({
  method: 'post',
  path: '/circles/{id}/campaigns',
  middleware: [writeGuard] as const,
  summary: 'Make a campaign in a circle you run. It starts forming, taking sign-ups',
  request: {
    params: Id,
    ...body(
      z
        .object({
          name: z.string().trim().min(1).max(100),
          kind: z
            .enum(['run', 'play', 'tracked'])
            .optional()
            .openapi({ description: 'Run (Kith.town schedules it), unless said otherwise.' }),
          gameId: z
            .string()
            .min(1)
            .max(80)
            .nullable()
            .optional()
            .openapi({ description: 'One of the circle’s games.' }),
          alsoOn: z.enum(SITE_IDS).optional().openapi({
            description:
              'A game site to make it on too, with your account there: salvageunion.io or Duality.town.'
          })
        })
        .strict()
    )
  },
  responses: {
    201: json(
      z.object({
        id: z.string().openapi({ description: 'Its address: /tables/{id} in the dashboard.' }),
        also: z
          .union([
            z.object({ site: z.enum(SITE_IDS), url: z.string() }),
            z.object({ site: z.enum(SITE_IDS), refusal: z.string() })
          ])
          .optional()
          .openapi({
            description:
              'Asked to make it on a game site too: its page there, or why it isn’t made there (the campaign is made here either way).'
          })
      }),
      'Made'
    ),
    400: refusal('No name, a name already taken, or not one of its games'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a circle you run'),
    415: refusal('Not JSON')
  }
})

const gamesRoute = createRoute({
  method: 'get',
  path: '/circles/{id}/games',
  summary: 'A circle’s games, and which of its campaigns play each',
  request: { params: Id },
  responses: {
    200: json(Games, 'Its games'),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    404: refusal('Not a circle you run')
  }
})

const addGameRoute = createRoute({
  method: 'post',
  path: '/circles/{id}/games',
  middleware: [writeGuard] as const,
  summary: 'Add a game to a circle you run',
  request: { params: Id, ...body(GameBody) },
  responses: {
    201: json(Games, 'Its games now'),
    400: refusal('Not a game Kith.town can keep, or a name another circle’s game has'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a circle you run'),
    409: refusal('It already has a game by that name'),
    415: refusal('Not JSON')
  }
})

const editGameRoute = createRoute({
  method: 'put',
  path: '/circles/{id}/games/{gameId}',
  middleware: [writeGuard] as const,
  summary: 'Change one of a circle’s games',
  request: { params: GameParams, ...body(GameBody) },
  responses: {
    200: json(Games, 'Its games now'),
    400: refusal('Not a game Kith.town can keep'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a circle you run, or not its game'),
    415: refusal('Not JSON')
  }
})

const deleteGameRoute = createRoute({
  method: 'delete',
  path: '/circles/{id}/games/{gameId}',
  middleware: [writeGuard] as const,
  summary: 'Delete one of a circle’s games that no campaign plays',
  request: { params: GameParams },
  responses: {
    200: json(Games, 'Its games now'),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a circle you run, or not its game'),
    409: refusal('A campaign plays it')
  }
})

const NOT_YOURS = 'Kith.town has no circle here that you run.'

async function gamesOf(env: Env, circleId: string) {
  const rows = await gameRows(env, circleId)
  return Games.parse({ games: rows.map(row => ({ ...row, tables: row.usage.campaigns })) })
}

async function gameIn(env: Env, circleId: string, gameId: string): Promise<boolean> {
  const game = await db(env)
    .select({ circleId: schema.games.circleId })
    .from(schema.games)
    .where(eq(schema.games.id, gameId))
    .get()
  return Boolean(game && circleOf(game) === circleId)
}

/** The request's `waitUntil`, or none where there is no execution context (a test's `app.fetch`). */
function waitUntilOf(c: Context<V1Env>): (work: Promise<unknown>) => void {
  try {
    const ctx = c.executionCtx
    return work => ctx.waitUntil(work)
  } catch {
    return () => undefined
  }
}

function invalid(c: Context<V1Env>, error: unknown) {
  if (error instanceof InvalidGame || error instanceof InvalidCampaign)
    return refuse(c, 'invalid', error.message)
  throw error
}

export function circleGamesRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(makeTableRoute, async c => {
    const userId = c.get('userId')!
    const circleId = await circleToRun(c.env, c.req.valid('param').id, userId)
    if (!circleId) return refuse(c, 'not_found', NOT_YOURS)
    const { name, kind, gameId, alsoOn } = c.req.valid('json')
    if (gameId && !(await gameIn(c.env, circleId, gameId)))
      return refuse(c, 'invalid', 'That isn’t one of this circle’s games.')
    // A table of a test game is a test table: it posts to Staging, like its game.
    const testGame = gameId
      ? (
          await db(c.env)
            .select({ staging: schema.games.staging })
            .from(schema.games)
            .where(eq(schema.games.id, gameId))
            .get()
        )?.staging === 1
      : false
    try {
      const id = await createCampaign(
        c.env,
        {
          name,
          kind: kind ?? 'run',
          ...(gameId ? { gameId } : {}),
          ...(testGame ? { staging: true } : {})
        },
        userId,
        circleId
      )
      if (alsoOn === undefined) return c.json({ id }, 201)
      // A test table posts only to Staging: it is never made on a live game site.
      if (testGame || (await circleIsStaging(c.env, circleId)))
        return c.json(
          { id, also: { site: alsoOn, refusal: 'A test campaign is made on Kith.town only.' } },
          201
        )
      return c.json({ id, also: await alsoMakeOn(c.env, alsoOn, id, userId, waitUntilOf(c)) }, 201)
    } catch (error) {
      return invalid(c, error)
    }
  })

  v1.openapi(gamesRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const circleId = await circleToRun(c.env, c.req.valid('param').id, userId)
    if (!circleId) return refuse(c, 'not_found', NOT_YOURS)
    return c.json(await gamesOf(c.env, circleId), 200)
  })

  v1.openapi(addGameRoute, async c => {
    const userId = c.get('userId')!
    const circleId = await circleToRun(c.env, c.req.valid('param').id, userId)
    if (!circleId) return refuse(c, 'not_found', NOT_YOURS)
    const input = c.req.valid('json')
    try {
      // A new game, never an edit by another door: a name this circle already has is a conflict.
      const before = (await gameRows(c.env, circleId)).map(g => g.name.toLowerCase())
      if (before.includes(input.name.toLowerCase()))
        return refuse(c, 'conflict', new GameExists().message)
      await putGame(c.env, undefined, gameInput(input), userId, circleId)
    } catch (error) {
      if (error instanceof GameExists) return refuse(c, 'conflict', error.message)
      return invalid(c, error)
    }
    return c.json(await gamesOf(c.env, circleId), 201)
  })

  v1.openapi(editGameRoute, async c => {
    const userId = c.get('userId')!
    const { id, gameId } = c.req.valid('param')
    const circleId = await circleToRun(c.env, id, userId)
    if (!circleId || !(await gameIn(c.env, circleId, gameId)))
      return refuse(c, 'not_found', NOT_YOURS)
    try {
      await putGame(c.env, gameId, gameInput(c.req.valid('json')), userId, circleId)
    } catch (error) {
      return invalid(c, error)
    }
    return c.json(await gamesOf(c.env, circleId), 200)
  })

  v1.openapi(deleteGameRoute, async c => {
    const userId = c.get('userId')!
    const { id, gameId } = c.req.valid('param')
    const circleId = await circleToRun(c.env, id, userId)
    if (!circleId || !(await gameIn(c.env, circleId, gameId)))
      return refuse(c, 'not_found', NOT_YOURS)
    try {
      await deleteGame(c.env, gameId, userId)
    } catch (error) {
      if (error instanceof InvalidGame) return refuse(c, 'conflict', error.message)
      throw error
    }
    return c.json(await gamesOf(c.env, circleId), 200)
  })
}

/** The parsed body as `putGame` takes it: a field left out stays out, rather than arriving as undefined. */
function gameInput(body: {
  name: string
  minPlayers?: number | null | undefined
  maxPlayers?: number | null | undefined
  defaultDurationMinutes?: number | null | undefined
  staging?: boolean | undefined
}): GameInput {
  const input: GameInput = { name: body.name }
  if (body.minPlayers !== undefined) input.minPlayers = body.minPlayers
  if (body.maxPlayers !== undefined) input.maxPlayers = body.maxPlayers
  if (body.defaultDurationMinutes !== undefined)
    input.defaultDurationMinutes = body.defaultDurationMinutes
  if (body.staging !== undefined) input.staging = body.staging
  return input
}
