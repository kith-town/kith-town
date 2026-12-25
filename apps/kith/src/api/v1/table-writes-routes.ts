import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { and, eq } from 'drizzle-orm'
import type { Context } from 'hono'
import { circleOf } from '../../circles/index.ts'
import type { Env } from '../../env.ts'
import type { PersonId } from '../../people.ts'
import { pagesForGame } from '../../cms/content.ts'
import { openPollFromConsole } from '../../console/polls.ts'
import { db, schema } from '../../db/index.ts'
import { MAX_DATES } from '../../polls/parse-dates.ts'
import { InvalidKnowledge, addLink, putPage, removeLink, removePage } from '../../hub/knowledge.ts'
import { InvalidListing, updateCatalogEntry, updateListing } from '../../hub/write.ts'
import { Id, body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { circleToRun } from './circle-routes.ts'
import { campaignToRun } from './table-routes.ts'

/**
 * The writes the console made for the site, moved under `/v1`: who may see a
 * table, its links and knowledge pages, its forming poll, and a game's catalog
 * entry. Each calls the console's own function; who may is `canAct` on the
 * row's circle (and, for a table, its GMs), asked afresh.
 */
const Visibility = z.enum(['public', 'members', 'organisers'])
const Ok = z.object({ ok: z.literal(true) })
const TableParams = z.object({ kind: z.enum(['campaign']), id: z.string().min(1).max(80) })
const LinkParams = TableParams.extend({ linkId: z.string().min(1).max(80) })
const PageParams = TableParams.extend({ slug: z.string().min(1).max(60) })
const GameParams = z.object({ id: z.string().min(1).max(80), gameId: z.string().min(1).max(80) })

const writeRefusals = {
  400: refusal('Not something Kith.town can keep'),
  401: refusal('Not signed in'),
  403: refusal('Not sent from Kith.town'),
  404: refusal('Not a campaign you run'),
  415: refusal('Not JSON')
}

const listingRoute = createRoute({
  method: 'put',
  path: '/tables/{kind}/{id}/listing',
  middleware: [writeGuard] as const,
  summary: 'Who may see a campaign you run',
  request: { params: TableParams, ...body(z.object({ visibility: Visibility }).strict()) },
  responses: { 200: json(Ok, 'Saved'), ...writeRefusals }
})

const addLinkRoute = createRoute({
  method: 'post',
  path: '/tables/{kind}/{id}/links',
  middleware: [writeGuard] as const,
  summary: 'Add a link to a campaign you run',
  request: {
    params: TableParams,
    ...body(
      z
        .object({
          label: z.string().min(1).max(80),
          url: z.string().url().max(2000),
          kind: z.enum(['vtt', 'sheet', 'rules', 'doc', 'discord', 'other']).optional(),
          visibility: Visibility.optional()
        })
        .strict()
    )
  },
  responses: { 201: json(z.object({ id: z.string() }), 'Added'), ...writeRefusals }
})

const removeLinkRoute = createRoute({
  method: 'delete',
  path: '/tables/{kind}/{id}/links/{linkId}',
  middleware: [writeGuard] as const,
  summary: 'Take a link off a campaign you run',
  request: { params: LinkParams },
  responses: { 200: json(Ok, 'Removed'), ...writeRefusals }
})

const putPageRoute = createRoute({
  method: 'put',
  path: '/tables/{kind}/{id}/pages/{slug}',
  middleware: [writeGuard] as const,
  summary: 'Write one of a campaign’s knowledge pages',
  request: {
    params: PageParams,
    ...body(
      z
        .object({
          title: z.string().min(1).max(120),
          body: z.string().max(50_000),
          visibility: Visibility.optional()
        })
        .strict()
    )
  },
  responses: { 200: json(Ok, 'Saved'), ...writeRefusals }
})

const removePageRoute = createRoute({
  method: 'delete',
  path: '/tables/{kind}/{id}/pages/{slug}',
  middleware: [writeGuard] as const,
  summary: 'Delete one of a campaign’s knowledge pages',
  request: { params: PageParams },
  responses: { 200: json(Ok, 'Deleted'), ...writeRefusals }
})

const formingPollRoute = createRoute({
  method: 'post',
  path: '/campaigns/{id}/poll',
  middleware: [writeGuard] as const,
  summary: 'Open a date poll to find a campaign that is getting ready its first date',
  request: {
    params: Id,
    ...body(
      z
        .object({
          dates: z
            .string()
            .min(1)
            .max(2000)
            .optional()
            .openapi({ description: 'The days that might work, one per line.' }),
          slots: z
            .array(z.object({ startsAt: z.number().int(), endsAt: z.number().int() }).strict())
            .min(1)
            .max(MAX_DATES)
            .optional()
            .openapi({
              description:
                'The days that might work, each with its start and closing time in Unix seconds. This or `dates`.'
            }),
          winRule: z
            .enum(['min_players', 'quorum_of_roster', 'best_available', 'organiser_picks'])
            .optional(),
          winThreshold: z.number().int().min(1).max(100).optional(),
          durationMinutes: z
            .number()
            .int()
            .min(15)
            .max(24 * 60)
            .optional()
        })
        .strict()
    )
  },
  responses: {
    201: json(z.object({ id: z.string() }), 'Opened'),
    ...writeRefusals,
    409: refusal('A poll is open for it already'),
    500: refusal('Kith.town has nowhere to post it yet')
  }
})

const catalogRoute = createRoute({
  method: 'patch',
  path: '/circles/{id}/games/{gameId}/catalog',
  middleware: [writeGuard] as const,
  summary: 'What the games page says about one of a circle’s games',
  request: {
    params: GameParams,
    ...body(
      z
        .object({
          category: z.enum(['ttrpg', 'board']).optional(),
          summary: z.string().max(600).nullable().optional(),
          coverUrl: z.string().max(2000).nullable().optional()
        })
        .strict()
    )
  },
  responses: {
    200: json(Ok, 'Saved'),
    ...writeRefusals,
    404: refusal('Not a circle you run, or not its game')
  }
})

const NOT_YOURS = 'You don’t run this campaign, or it’s gone.'

function invalid(c: Context<V1Env>, error: unknown) {
  if (error instanceof InvalidKnowledge || error instanceof InvalidListing)
    return refuse(c, 'invalid', error.message)
  throw error
}

/** A page kept to whoever runs the circle: a campaign's GM who doesn't can't see it, so may not write over it. */
async function isCirclesOwn(env: Env, id: string, slug: string): Promise<boolean> {
  const { pages } = schema
  const page = await db(env)
    .select({ visibility: pages.visibility })
    .from(pages)
    .where(and(eq(pages.targetType, 'campaign'), eq(pages.targetId, id), eq(pages.slug, slug)))
    .get()
  return page?.visibility === 'organisers'
}

const TAKEN =
  'This campaign has a page at that address already, which you can’t write over. Copy your words, then write a new page from the campaign’s page, under another title.'

const runsItsCircle = async (
  env: Env,
  campaign: typeof schema.campaigns.$inferSelect,
  userId: PersonId
): Promise<boolean> => Boolean(await circleToRun(env, circleOf(campaign), userId))

export function tableWritesRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(listingRoute, async c => {
    const userId = c.get('userId')!
    const { id } = c.req.valid('param')
    if (!(await campaignToRun(c.env, id, userId))) return refuse(c, 'not_found', NOT_YOURS)
    try {
      await updateListing(c.env, 'campaign', id, c.req.valid('json'), userId)
    } catch (error) {
      return invalid(c, error)
    }
    return c.json({ ok: true as const }, 200)
  })

  v1.openapi(addLinkRoute, async c => {
    const userId = c.get('userId')!
    const { kind, id } = c.req.valid('param')
    const campaign = await campaignToRun(c.env, id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    const own = c.req.valid('json').visibility === 'organisers'
    if (own && !(await runsItsCircle(c.env, campaign, userId)))
      return refuse(
        c,
        'invalid',
        'Only whoever runs its circle can keep a link to themselves. Pick who else sees it.'
      )
    try {
      return c.json({ id: await addLink(c.env, kind, id, c.req.valid('json'), userId) }, 201)
    } catch (error) {
      return invalid(c, error)
    }
  })

  v1.openapi(removeLinkRoute, async c => {
    const userId = c.get('userId')!
    const { id, linkId } = c.req.valid('param')
    const campaign = await campaignToRun(c.env, id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    // Only one of this table's own links: an id from another table is not found.
    const link = await db(c.env)
      .select({ visibility: schema.links.visibility })
      .from(schema.links)
      .where(
        and(
          eq(schema.links.id, linkId),
          eq(schema.links.targetType, 'campaign'),
          eq(schema.links.targetId, id)
        )
      )
      .get()
    // One kept to whoever runs its circle isn't there, for a GM who doesn't.
    const hidden =
      link?.visibility === 'organisers' && !(await runsItsCircle(c.env, campaign, userId))
    if (!link || hidden) return refuse(c, 'not_found', 'That campaign has no such link.')
    try {
      await removeLink(c.env, linkId, userId)
    } catch (error) {
      return invalid(c, error)
    }
    return c.json({ ok: true as const }, 200)
  })

  v1.openapi(putPageRoute, async c => {
    const userId = c.get('userId')!
    const { kind, id, slug } = c.req.valid('param')
    const campaign = await campaignToRun(c.env, id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    // An imported page of that address is the one shown: written over, this one could never be read.
    if ((await pagesForGame(c.env, id)).some(page => page.slug === slug))
      return refuse(c, 'invalid', TAKEN)
    const wanted = c.req.valid('json').visibility === 'organisers'
    if (
      (wanted || (await isCirclesOwn(c.env, id, slug))) &&
      !(await runsItsCircle(c.env, campaign, userId))
    )
      return refuse(
        c,
        'invalid',
        wanted
          ? 'Only whoever runs its circle can keep a page to themselves. Pick who else can read it.'
          : TAKEN
      )
    try {
      await putPage(c.env, kind, id, slug, c.req.valid('json'), userId)
    } catch (error) {
      return invalid(c, error)
    }
    return c.json({ ok: true as const }, 200)
  })

  v1.openapi(removePageRoute, async c => {
    const userId = c.get('userId')!
    const { kind, id, slug } = c.req.valid('param')
    const campaign = await campaignToRun(c.env, id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    const hidden =
      (await isCirclesOwn(c.env, id, slug)) && !(await runsItsCircle(c.env, campaign, userId))
    if (hidden || !(await removePage(c.env, kind, id, slug, userId)))
      return refuse(c, 'not_found', 'That campaign has no such page.')
    return c.json({ ok: true as const }, 200)
  })

  v1.openapi(formingPollRoute, async c => {
    const userId = c.get('userId')!
    const { id } = c.req.valid('param')
    const campaign = await campaignToRun(c.env, id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    const input = c.req.valid('json')
    const result = await openPollFromConsole(
      c.env,
      {
        ...input,
        durationMinutes: input.durationMinutes ?? campaign.durationMinutes ?? undefined,
        campaignId: id,
        ...(campaign.gameId ? { gameId: campaign.gameId } : {})
      },
      userId
    )
    if (result.ok) return c.json({ id: result.pollId }, 201)
    if (result.status === 409) return refuse(c, 'conflict', result.error)
    return refuse(c, 'invalid', result.error)
  })

  v1.openapi(catalogRoute, async c => {
    const userId = c.get('userId')!
    const { id, gameId } = c.req.valid('param')
    const circleId = await circleToRun(c.env, id, userId)
    if (!circleId) return refuse(c, 'not_found', 'You don’t run this circle, or it’s gone.')
    const game = await db(c.env)
      .select({ circleId: schema.games.circleId })
      .from(schema.games)
      .where(eq(schema.games.id, gameId))
      .get()
    if (!game || circleOf(game) !== circleId)
      return refuse(c, 'not_found', 'That circle has no such game.')
    try {
      await updateCatalogEntry(c.env, gameId, c.req.valid('json'), userId)
    } catch (error) {
      return invalid(c, error)
    }
    return c.json({ ok: true as const }, 200)
  })
}
