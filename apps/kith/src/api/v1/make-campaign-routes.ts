import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import type { Context } from 'hono'
import { eq } from 'drizzle-orm'
import { InvalidCampaign, createCampaign } from '../../campaigns/write.ts'
import { ownCircle } from '../../circles/own.ts'
import { WordsConflict, putGameWords } from '../../cms/game-words.ts'
import { db, schema } from '../../db/index.ts'
import type { Env } from '../../env.ts'
import type { PersonId } from '../../people.ts'
import { circleIsStaging } from '../../projection/staging.ts'
import { makeOnAsWell } from '../../site-making.ts'
import { SITE_IDS } from '../../sites.ts'
import { System } from './campaign-routes.ts'
import { circleToRun } from './circle-routes.ts'
import { Id, body, json, refusal, refuse, waitUntilOf, writeGuard, type V1Env } from './http.ts'
import { AlsoMade } from './make-on-routes.ts'

/**
 * Making a campaign: in a circle somebody runs, which they name when they have several, or in
 * their own, which is made with their first campaign and never asked about.
 */
const NewCampaign = z
  .object({
    name: z.string().trim().min(1).max(100),
    system: System.optional(),
    alsoOn: z.enum(SITE_IDS).optional().openapi({
      description:
        'A game site to make it on too, with your account there: salvageunion.io or Duality.town.'
    })
  })
  .strict()

const made = json(
  z.object({
    id: z.string().openapi({ description: 'Its address: /games/{id}.' }),
    also: AlsoMade.optional().openapi({
      description:
        'Asked to make it on a game site too: its page there, or why it isn’t made there (the campaign is made here either way).'
    })
  }),
  'Made'
)

const refusals = {
  400: refusal('No name, or a name already taken'),
  401: refusal('Not signed in'),
  403: refusal('Not sent from Kith.town'),
  415: refusal('Not JSON')
}

const makeRoute = createRoute({
  method: 'post',
  path: '/campaigns',
  middleware: [writeGuard] as const,
  summary: 'Make a campaign, with you as its GM. It starts forming, taking sign-ups',
  description:
    'It goes in the first circle you started, or in one Kith.town makes for you with your first campaign.',
  request: { ...body(NewCampaign) },
  responses: { 201: made, ...refusals }
})

const makeInCircleRoute = createRoute({
  method: 'post',
  path: '/circles/{id}/campaigns',
  middleware: [writeGuard] as const,
  summary: 'Make a campaign in a circle you run. It starts forming, taking sign-ups',
  request: { params: Id, ...body(NewCampaign) },
  responses: { 201: made, ...refusals, 404: refusal('Not a circle you run') }
})

async function make(
  c: Context<V1Env>,
  circleId: string,
  userId: PersonId,
  { name, system, alsoOn }: z.infer<typeof NewCampaign>
) {
  const id = await createCampaign(c.env, { name }, userId, circleId)
  if (system) await nameSystem(c.env, id, system, userId)
  if (alsoOn === undefined) return { id }
  // A test campaign posts only to Staging: it is never made on a live game site.
  if (await circleIsStaging(c.env, circleId))
    return {
      id,
      also: { site: alsoOn, refusal: 'A test campaign is made on Kith.town only.' }
    }
  return { id, also: await makeOnAsWell(c.env, alsoOn, id, userId, waitUntilOf(c)) }
}

/** The campaign is made whatever becomes of this: its GM can name its game in Settings. */
async function nameSystem(env: Env, id: string, system: string, actor: PersonId) {
  const campaign = await db(env)
    .select()
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, id))
    .get()
  if (!campaign) return
  try {
    await putGameWords(env, campaign, { system }, actor)
  } catch (error) {
    if (!(error instanceof WordsConflict)) console.error('game not named', id, error)
  }
}

export function makeCampaignRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(makeRoute, async c => {
    const userId = c.get('userId')!
    // Somebody Kith has no record of (a cookie that outlived its account) makes nothing.
    const known = await db(c.env)
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .get()
    if (!known) return refuse(c, 'unauthenticated', 'Sign in first.')
    try {
      const circleId = await ownCircle(c.env, userId)
      return c.json(await make(c, circleId, userId, c.req.valid('json')), 201)
    } catch (error) {
      if (error instanceof InvalidCampaign) return refuse(c, 'invalid', error.message)
      throw error
    }
  })

  v1.openapi(makeInCircleRoute, async c => {
    const userId = c.get('userId')!
    const circleId = await circleToRun(c.env, c.req.valid('param').id, userId)
    if (!circleId) return refuse(c, 'not_found', 'You don’t run this circle, or it’s gone.')
    try {
      return c.json(await make(c, circleId, userId, c.req.valid('json')), 201)
    } catch (error) {
      if (error instanceof InvalidCampaign) return refuse(c, 'invalid', error.message)
      throw error
    }
  })
}
