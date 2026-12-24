import { TableToRun, type TableToRun as Table } from './table-schema.ts'
import type { PersonId } from '../../people.ts'
import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { and, eq, isNull } from 'drizzle-orm'
import { circleOf } from '../../circles/index.ts'
import {
  GAME_WORD_LIMITS,
  InvalidWords,
  WordsConflict,
  MAX_UPLOAD_BYTES,
  UPLOAD_TYPES,
  gameWordsOf,
  putGameWords,
  upload,
  uploadType
} from '../../cms/game-words.ts'
import { db, schema } from '../../db/index.ts'
import type { Env } from '../../env.ts'
import { canAct } from '../../hub/visibility.ts'
import { Id, body, json, refusal, refuse, uploadGuard, writeGuard, type V1Env } from './http.ts'
import { GameWords } from './schemas.ts'

/**
 * The dashboard's Tables: the tables you may run, and each one's Page
 * tab, where its own words (tagline, pitch, art) are written. Who may is
 * `canAct` in the campaign, asked afresh on every read and write: its GMs and
 * whoever runs its circle. Anybody else is told there is no such table, as on
 * every other read.
 */
const tablesRoute = createRoute({
  method: 'get',
  path: '/me/tables',
  summary: 'The campaigns you may run: the ones you GM, and every campaign in a circle you run',
  responses: {
    200: json(z.object({ tables: z.array(TableToRun) }), 'Your campaigns'),
    401: refusal('Not signed in')
  }
})

const wordsRoute = createRoute({
  method: 'get',
  path: '/campaigns/{id}/words',
  summary: 'What a campaign’s page says about it, for whoever runs it',
  request: { params: Id },
  responses: {
    200: json(GameWords, 'Its words'),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    404: refusal('Not a campaign you run')
  }
})

const optional = (schema: z.ZodTypeAny, description: string) =>
  schema.nullable().optional().openapi({ description })

const putWordsRoute = createRoute({
  method: 'put',
  path: '/campaigns/{id}/words',
  middleware: [writeGuard] as const,
  summary:
    'Rewrite a campaign’s page: the fields sent change, null or empty clears one, the rest stay',
  request: {
    params: Id,
    ...body(
      z.object({
        // The limits are checked once trimmed (src/cms/game-words.ts), so a pasted trailing space never counts.
        tagline: optional(z.string(), `At most ${GAME_WORD_LIMITS.tagline} characters.`),
        system: optional(
          z.string(),
          `The game it plays, at most ${GAME_WORD_LIMITS.system} characters.`
        ),
        pitch: optional(z.string(), `Markdown, at most ${GAME_WORD_LIMITS.pitch} characters.`),
        heroUrl: optional(z.string(), '`/media/<key>` from an upload, or an https link.'),
        logoUrl: optional(z.string(), '`/media/<key>` from an upload, or an https link.'),
        soundUrl: optional(z.string(), '`/media/<key>` from an upload, or an https link.')
      })
    )
  },
  responses: {
    200: json(GameWords, 'Its words, saved'),
    400: refusal('Not words Kith.town keeps'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a campaign you run'),
    409: refusal('Its address is a board game’s too, or not one its page can be read by'),
    415: refusal('Not JSON')
  }
})

const mediaRoute = createRoute({
  method: 'post',
  path: '/campaigns/{id}/media',
  middleware: [uploadGuard] as const,
  summary: 'Keep an image or a sound for a campaign’s page; the answer is where it is served',
  description: `Send the file itself as the body, with its own type (${UPLOAD_TYPES.join(', ')}), at most 20 MB.`,
  request: {
    params: Id,
    body: {
      content: Object.fromEntries(
        UPLOAD_TYPES.map(type => [type, { schema: z.string().openapi({ format: 'binary' }) }])
      ),
      required: true
    }
  },
  responses: {
    201: json(
      z.object({ url: z.string().openapi({ description: '`/media/<key>`, never changing.' }) }),
      'Kept'
    ),
    400: refusal('Empty, or too big'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a campaign you run'),
    415: refusal('Not a type Kith.town keeps'),
    503: refusal('Kith.town has nowhere to keep files')
  }
})

const STATE_ORDER = { RUNNING: 0, FORMING: 1, HIATUS: 2, CONCLUDED: 3 } as const

/** The tables `canAct` lets this person run, from the circles they run and the tables they GM. */
export async function tablesOf(env: Env, userId: PersonId): Promise<Table[]> {
  const d = db(env)
  const campaigns = await d
    .select()
    .from(schema.campaigns)
    .where(isNull(schema.campaigns.offAt))
    .all()
  // Whoever runs a circle runs every table in it: canAct, asked once per circle.
  // A failed Discord lookup is a circle not run, so one guild can't take the list down.
  const circles = [...new Set(campaigns.map(circleOf))]
  const runs = new Set<string>()
  await Promise.all(
    circles.map(async circleId => {
      const may = await canAct(env, userId, { circleId }).catch((error: unknown) => {
        console.error('me/tables: canAct failed', circleId, error)
        return false
      })
      if (may) runs.add(circleId)
    })
  )
  // The rest: the tables canAct lets them run as their GM (answered from Kith's own rows).
  const seats = await d
    .select({ campaignId: schema.campaignMembers.campaignId })
    .from(schema.campaignMembers)
    .where(and(eq(schema.campaignMembers.userId, userId), eq(schema.campaignMembers.role, 'gm')))
    .all()
  const seated = new Set(seats.map(seat => seat.campaignId))
  const gm = new Set<string>()
  for (const { campaignId } of seats) {
    const campaign = campaigns.find(c => c.id === campaignId)
    if (
      campaign &&
      !runs.has(circleOf(campaign)) &&
      (await canAct(env, userId, { circleId: circleOf(campaign), campaignId }).catch(() => false))
    ) {
      gm.add(campaignId)
    }
  }

  return campaigns
    .flatMap((c): Table[] => {
      const circleId = circleOf(c)
      const role = runs.has(circleId) ? 'organiser' : gm.has(c.id) ? 'gm' : null
      return role
        ? [
            {
              id: c.id,
              circleId,
              name: c.name,
              state: c.state as Table['state'],
              role,
              runs: seated.has(c.id)
            }
          ]
        : []
    })
    .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.name.localeCompare(b.name))
}

/** The campaign, when this person may run it. */
export async function campaignToRun(env: Env, id: string, userId: PersonId | undefined) {
  if (!userId) return undefined
  const campaign = await db(env)
    .select()
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, id))
    .get()
  if (!campaign) return undefined
  // A failed Discord lookup is a refusal, as on the Tables list, never a 500.
  const may = await canAct(env, userId, {
    circleId: circleOf(campaign),
    campaignId: campaign.id
  }).catch((error: unknown) => {
    console.error('campaignToRun: canAct failed', campaign.id, error)
    return false
  })
  return may ? campaign : undefined
}

const NOT_YOURS = 'You don’t run this campaign, or it’s gone.'

export function tableRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(tablesRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json({ tables: await tablesOf(c.env, userId) }, 200)
  })

  v1.openapi(wordsRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    return c.json(await gameWordsOf(c.env, campaign), 200)
  })

  v1.openapi(putWordsRoute, async c => {
    const userId = c.get('userId')!
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    try {
      return c.json(await putGameWords(c.env, campaign, c.req.valid('json'), userId), 200)
    } catch (error) {
      if (error instanceof InvalidWords) return refuse(c, 'invalid', error.message)
      if (error instanceof WordsConflict) return refuse(c, 'conflict', error.message)
      throw error
    }
  })

  v1.openapi(mediaRoute, async c => {
    const userId = c.get('userId')!
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    const type = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
    if (!uploadType(type))
      return refuse(c, 'unsupported', `Kith.town keeps ${UPLOAD_TYPES.join(', ')}.`)
    // Its length up front, so a file too big is refused before it is read.
    const length = Number(c.req.header('content-length'))
    if (!Number.isFinite(length) || length <= 0)
      return refuse(c, 'invalid', 'Send the file with its length.')
    if (length > MAX_UPLOAD_BYTES) return refuse(c, 'invalid', 'That file is over 20 MB.')
    try {
      const url = await upload(c.env, type, await c.req.arrayBuffer(), userId, campaign.id)
      if (!url)
        return c.json(
          {
            error: { code: 'internal' as const, message: 'Kith.town can’t keep files right now.' }
          },
          503
        )
      return c.json({ url }, 201)
    } catch (error) {
      if (error instanceof InvalidWords) return refuse(c, 'invalid', error.message)
      throw error
    }
  })
}
