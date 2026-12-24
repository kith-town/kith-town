import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import type { Context } from 'hono'
import { circleOfCampaign } from '../../circles/index.ts'
import {
  LINE_MAX,
  MAX_LINES,
  addLine,
  changeLine,
  hasLines,
  linesOf,
  removeLine
} from '../../hub/lines.ts'
import { gameFor } from '../../hub/safety.ts'
import { canAct } from '../../hub/visibility.ts'
import type { PersonId } from '../../people.ts'
import { body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { freshViewerIn } from './viewer.ts'
import { actorOf } from './writes.ts'

/** A campaign's lines and veils (`src/hub/lines.ts`): for the people in it alone, on kith.town. */
const Slug = z.object({ slug: z.string().min(1).max(80) })
const Line = z.object({ id: z.string(), kind: z.enum(['line', 'veil']), body: z.string() })
const Words = z.object({
  kind: z.enum(['line', 'veil']),
  body: z.string().trim().min(1).max(LINE_MAX)
})
const Lines = z.object({
  lines: z.array(Line),
  mayRemove: z
    .boolean()
    .openapi({ description: 'Yours to change and take off: you run the campaign.' })
})

const Refusals = {
  401: refusal('Not signed in'),
  403: refusal('Not yours to change, or not from this origin'),
  404: refusal('Not a campaign you are in'),
  415: refusal('Not JSON')
}

const listRoute = createRoute({
  method: 'get',
  path: '/homes/{slug}/lines',
  summary:
    'What stays out of a campaign you are in (lines), or out of view (veils). Never who asked',
  request: { params: Slug },
  responses: {
    200: json(Lines, 'The list'),
    401: refusal('Not signed in'),
    404: refusal('Not a campaign you are in')
  }
})

const addRoute = createRoute({
  method: 'post',
  path: '/homes/{slug}/lines',
  middleware: [writeGuard] as const,
  summary: 'Add a line or a veil. Nobody is told who did, the GM included',
  request: {
    params: Slug,
    ...body(Words)
  },
  responses: {
    200: json(Lines, 'The list now'),
    400: refusal('Empty or too long'),
    409: refusal(`Already ${MAX_LINES} of them`),
    ...Refusals
  }
})

const changeRoute = createRoute({
  method: 'put',
  path: '/homes/{slug}/lines/{id}',
  middleware: [writeGuard] as const,
  summary: 'Change a line’s or a veil’s words, or which it is, for whoever in the campaign runs it',
  request: { params: Slug.extend({ id: z.string().min(1).max(80) }), ...body(Words) },
  responses: {
    200: json(Lines, 'The list now'),
    400: refusal('Empty or too long'),
    409: refusal('Another entry says that already'),
    ...Refusals
  }
})

const removeRoute = createRoute({
  method: 'delete',
  path: '/homes/{slug}/lines/{id}',
  middleware: [writeGuard] as const,
  summary: 'Take a line or a veil off the list, for whoever in the campaign runs it',
  request: { params: Slug.extend({ id: z.string().min(1).max(80) }) },
  responses: { 200: json(Lines, 'The list now'), ...Refusals }
})

const NOT_IN = 'You aren’t in this campaign, or it’s gone.'

export function lineRoutes(v1: OpenAPIHono<V1Env>) {
  /** The campaign, for somebody in it, and whether they run it. A circle's owner who isn't in it has no list, unless it has no GM (`hasLines`). */
  const mine = async (c: Context<V1Env>, slug: string, person: PersonId) => {
    const game = await gameFor(
      c.env,
      slug,
      await freshViewerIn(c.env, person, await circleOfCampaign(c.env, slug))
    )
    if (game?.kind !== 'campaign' || !(await hasLines(c.env, game, person))) return undefined
    const runs = await canAct(c.env, person, { circleId: game.circleId, campaignId: game.id })
    return { game, runs }
  }

  v1.openapi(listRoute, async c => {
    const actor = c.get('userId') && (await actorOf(c.env, c.get('userId')!))
    if (!actor) return refuse(c, 'unauthenticated', 'Sign in first.')
    const at = await mine(c, c.req.valid('param').slug, actor.person)
    if (!at) return refuse(c, 'not_found', NOT_IN)
    return c.json({ lines: await linesOf(c.env, at.game.id), mayRemove: at.runs }, 200)
  })

  v1.openapi(addRoute, async c => {
    const actor = await actorOf(c.env, c.get('userId')!)
    if (!actor) return refuse(c, 'unauthenticated', 'Sign in first.')
    const at = await mine(c, c.req.valid('param').slug, actor.person)
    if (!at) return refuse(c, 'not_found', NOT_IN)
    const { kind, body } = c.req.valid('json')
    if ((await addLine(c.env, at.game, actor.person, kind, body)) === 'full')
      return refuse(
        c,
        'conflict',
        `There are ${MAX_LINES} on the list already. Ask your GM to join some together.`
      )
    return c.json({ lines: await linesOf(c.env, at.game.id), mayRemove: at.runs }, 200)
  })

  v1.openapi(changeRoute, async c => {
    const actor = await actorOf(c.env, c.get('userId')!)
    if (!actor) return refuse(c, 'unauthenticated', 'Sign in first.')
    const { slug, id } = c.req.valid('param')
    const at = await mine(c, slug, actor.person)
    if (!at) return refuse(c, 'not_found', NOT_IN)
    if (!at.runs) return refuse(c, 'forbidden', 'Only its GM can change the list.')
    const { kind, body } = c.req.valid('json')
    const done = await changeLine(c.env, at.game.id, id, kind, body)
    if (done === 'gone') return refuse(c, 'not_found', 'That one has been taken off the list.')
    if (done === 'taken') return refuse(c, 'conflict', 'That subject is on the list already.')
    return c.json({ lines: await linesOf(c.env, at.game.id), mayRemove: true }, 200)
  })

  v1.openapi(removeRoute, async c => {
    const actor = await actorOf(c.env, c.get('userId')!)
    if (!actor) return refuse(c, 'unauthenticated', 'Sign in first.')
    const { slug, id } = c.req.valid('param')
    const at = await mine(c, slug, actor.person)
    if (!at) return refuse(c, 'not_found', NOT_IN)
    if (!at.runs) return refuse(c, 'forbidden', 'Only its GM can take one off the list.')
    // Gone already is as asked.
    await removeLine(c.env, at.game.id, id)
    return c.json({ lines: await linesOf(c.env, at.game.id), mayRemove: true }, 200)
  })
}
