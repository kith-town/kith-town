import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import type { Context } from 'hono'
import { circleOfCampaign } from '../../circles/index.ts'
import { InvalidWords, upload } from '../../cms/game-words.ts'
import { gameFor } from '../../hub/safety.ts'
import {
  type Refused,
  addPage,
  deletePage,
  hidePage,
  listPages,
  namesakes,
  readPage,
  savePage,
  wikiFor
} from '../../hub/wiki.ts'
import { historyOf, putBackEdit, readEdit } from '../../hub/wiki-history.ts'
import type { Reader } from '../../hub/wiki-pages.ts'
import { WIKI_LIMITS, WIKI_PICTURE_BYTES, WIKI_PICTURE_TYPES } from '../../wiki-words.ts'
import {
  body,
  json,
  otherDoor,
  refusal,
  refuse,
  uploadGuard,
  writeGuard,
  type V1Env
} from './http.ts'
import { Person, orNull } from './schemas.ts'
import { freshViewerIn } from './viewer.ts'
import { actorOf } from './writes.ts'

/** A campaign's wiki (`src/hub/wiki.ts`): for the people in it alone, on kith.town and its game's own site. */
const Slug = z.object({ slug: z.string().min(1).max(80) })
const PageAt = Slug.extend({ page: z.string().min(1).max(80) })
const EditAt = PageAt.extend({ edit: z.coerce.number().int().positive() })

const Row = z
  .object({
    slug: z.string(),
    title: z.string(),
    oldTitles: z
      .array(z.string())
      .openapi({ description: 'What it was called before: a link written then still leads here.' }),
    kind: z.string().openapi({
      description: 'character, npc, place, item, lore, or one of the campaign’s own by its name.'
    }),
    summary: z.string(),
    pictureUrl: z.string().nullable(),
    hidden: z.boolean().openapi({ description: 'Only its GM is ever told of one that is.' }),
    player: orNull(Person).openapi({ description: 'On a character’s page, who plays them.' }),
    noCharacter: z.boolean().openapi({
      description: 'That player has no character yet, so the page has their own name.'
    }),
    characterAway: z.string().optional().openapi({
      description: 'The game site that couldn’t say whom they play just now, by its name.'
    })
  })
  .openapi('WikiRow')

const Mention = z.discriminatedUnion('in', [
  z.object({
    in: z.literal('page'),
    slug: z.string(),
    title: z.string(),
    kind: z.string(),
    hidden: z.boolean()
  }),
  z.object({
    in: z.literal('recap'),
    sessionId: z.string(),
    title: z.string(),
    quote: z.string()
  })
])

const Page = Row.extend({
  id: z.string().openapi({
    description: 'What a change to it names. Its address can go to another page, its id never does.'
  }),
  body: z.string().openapi({
    description:
      'Markdown, with [[links]]. One you can’t open has lost its title, if it had others words.'
  }),
  gmNotes: z.string().nullable().openapi({ description: 'Null unless you are its GM.' }),
  version: z.string(),
  notesVersion: z.string().nullable(),
  changedBy: orNull(Person),
  changedAt: z.number().int().nullable(),
  sheetUrl: z.string().nullable(),
  played: z
    .boolean()
    .openapi({ description: 'A player’s in the party now, which says what it is called.' }),
  mayWrite: z.boolean(),
  mayRun: z.boolean().openapi({ description: 'Yours to hide and delete: you are its GM.' }),
  mentions: z.array(Mention)
}).openapi('WikiPage')

const Writing = z
  .object({
    title: z.string().min(1).max(WIKI_LIMITS.title),
    kind: z.string().min(1).max(WIKI_LIMITS.kind),
    summary: z.string().max(WIKI_LIMITS.summary),
    body: z.string().max(WIKI_LIMITS.body),
    pictureUrl: z.string().max(200).nullable(),
    gmNotes: z.string().max(WIKI_LIMITS.gmNotes).optional(),
    hidden: z.boolean().optional()
  })
  .strict()
const From = z.object({
  id: z.string().max(80),
  version: z.string().max(80),
  notesVersion: z.string().max(80).optional()
})
const Saved = z.object({ slug: z.string() })

const Edit = z.object({
  id: z.number().int(),
  by: orNull(Person),
  at: z.number().int(),
  gmOnly: z.boolean(),
  notesChanged: z.boolean(),
  current: z.boolean()
})

const reads = {
  401: refusal('Not signed in'),
  404: refusal('Not a campaign you are in, or no such page')
}
const writes = {
  ...reads,
  400: refusal('Not something Kith.town can keep'),
  403: refusal('Not yours to change, or not from this origin'),
  409: refusal('Changed since, or its title is another page’s'),
  415: refusal('Not JSON')
}

const listRoute = createRoute({
  method: 'get',
  path: '/homes/{slug}/wiki',
  summary: 'The wiki of a campaign you are in: every page, or those a search finds',
  request: { params: Slug, query: z.object({ q: z.string().max(100).optional() }) },
  responses: {
    200: json(
      z.object({
        pages: z.array(Row),
        mayRun: z.boolean(),
        namesakes: z
          .array(z.object({ title: z.string(), hidden: z.string(), shown: z.string() }))
          .openapi({
            description: 'For its GM: hidden pages whose title a player has since used, by address.'
          })
      }),
      'Its pages'
    ),
    ...reads
  }
})
const pageRoute = createRoute({
  method: 'get',
  path: '/homes/{slug}/wiki/{page}',
  summary: 'One page of the wiki',
  request: { params: PageAt },
  responses: { 200: json(Page, 'The page'), ...reads }
})
const addRoute = createRoute({
  method: 'post',
  path: '/homes/{slug}/wiki',
  middleware: [writeGuard] as const,
  summary: 'Add a page to the wiki of a campaign you are in',
  request: { params: Slug, ...body(Writing) },
  responses: { 201: json(Saved, 'Added'), ...writes }
})
const saveRoute = createRoute({
  method: 'put',
  path: '/homes/{slug}/wiki/{page}',
  middleware: [writeGuard] as const,
  summary: 'Change a page: anybody in the campaign, but a character’s is its player’s and the GM’s',
  request: {
    params: PageAt,
    ...body(Writing.extend({ ...From.shape, given: z.string().max(WIKI_LIMITS.body).optional() }))
  },
  responses: { 200: json(Saved, 'Saved'), ...writes }
})
const hiddenRoute = createRoute({
  method: 'put',
  path: '/homes/{slug}/wiki/{page}/hidden',
  middleware: [writeGuard] as const,
  summary: 'Hide a page from the players, or show it to them, for the campaign’s GM',
  request: { params: PageAt, ...body(z.object({ hidden: z.boolean() }).strict()) },
  responses: { 200: json(Saved, 'Saved'), ...writes }
})
const deleteRoute = createRoute({
  method: 'delete',
  path: '/homes/{slug}/wiki/{page}',
  middleware: [writeGuard] as const,
  summary: 'Delete a page and its history, for the campaign’s GM',
  request: { params: PageAt, ...body(From.pick({ id: true, version: true })) },
  responses: { 200: json(z.object({ ok: z.literal(true) }), 'Deleted'), ...writes }
})
const historyRoute = createRoute({
  method: 'get',
  path: '/homes/{slug}/wiki/{page}/history',
  summary: 'Every save of a page, newest first',
  request: { params: PageAt },
  responses: { 200: json(z.object({ edits: z.array(Edit) }), 'Its saves'), ...reads }
})
const editRoute = createRoute({
  method: 'get',
  path: '/homes/{slug}/wiki/{page}/history/{edit}',
  summary: 'A page as one save left it',
  request: { params: EditAt },
  responses: {
    200: json(
      z.object({
        title: z.string(),
        kind: z.string(),
        summary: z.string(),
        body: z.string(),
        gmNotes: z.string().nullable(),
        pictureUrl: z.string().nullable()
      }),
      'The page then'
    ),
    ...reads
  }
})
const backRoute = createRoute({
  method: 'post',
  path: '/homes/{slug}/wiki/{page}/history/{edit}',
  middleware: [writeGuard] as const,
  summary: 'Put a page back as one save left it',
  request: { params: EditAt, ...body(From.strict()) },
  responses: { 200: json(Saved, 'Put back'), ...writes }
})
const pictureRoute = createRoute({
  method: 'post',
  path: '/homes/{slug}/wiki-pictures',
  middleware: [uploadGuard] as const,
  summary: 'Keep a picture for a page of the wiki; the answer is where it is served',
  request: {
    params: Slug,
    body: {
      content: Object.fromEntries(
        WIKI_PICTURE_TYPES.map(type => [type, { schema: z.string().openapi({ format: 'binary' }) }])
      ),
      required: true
    }
  },
  responses: {
    201: json(z.object({ url: z.string() }), 'Kept'),
    ...writes,
    415: refusal('Not a picture Kith.town keeps'),
    503: refusal('Kith.town has nowhere to keep files')
  }
})

const NOT_IN = 'You aren’t in this campaign, or it’s gone.'
const NO_PAGE = 'This page isn’t in the wiki. It may have been deleted.'

export function wikiRoutes(v1: OpenAPIHono<V1Env>) {
  /** The wiki of a campaign the asker is in, as they may read it; else the refusal. */
  const wikiAt = async (c: Context<V1Env>, slug: string) => {
    const userId = c.get('userId')
    const actor = userId && (await actorOf(c.env, userId))
    if (!actor) return { no: refuse(c, 'unauthenticated', 'Sign in first.') }
    const viewer = await freshViewerIn(c.env, actor.person, await circleOfCampaign(c.env, slug))
    const game = await gameFor(c.env, slug, viewer)
    const reader = game?.kind === 'campaign' && (await wikiFor(c.env, game, actor.person))
    return reader ? { reader } : { no: refuse(c, 'not_found', NOT_IN) }
  }

  /** What a write answers. */
  const said = (c: Context<V1Env>, reader: Reader, outcome: Refused) => {
    switch (outcome.refused) {
      case 'gone':
        return refuse(c, 'not_found', NO_PAGE)
      case 'not-yours':
        return refuse(
          c,
          'forbidden',
          reader.gm ? 'That isn’t yours to change.' : 'Only its player and your GM can do that.'
        )
      case 'changed':
        return refuse(c, 'conflict', 'Somebody else saved this page while you were writing.')
      case 'full':
        return refuse(
          c,
          'conflict',
          `The wiki has ${WIKI_LIMITS.pages} pages, which is as many as it holds.`
        )
      case 'played':
        return refuse(
          c,
          'conflict',
          'This player is in the party, so their page stays while they are.'
        )
      case 'taken':
        return refuse(c, 'conflict', `There’s already a page called ${outcome.title}.`)
      default:
        return refuse(c, 'invalid', outcome.message)
    }
  }

  v1.openapi(listRoute, async c => {
    const { reader, no } = await wikiAt(c, c.req.valid('param').slug)
    if (!reader) return no
    return c.json(
      {
        pages: await listPages(c.env, reader, c.req.valid('query').q),
        mayRun: reader.gm,
        namesakes: namesakes(reader)
      },
      200
    )
  })

  v1.openapi(pageRoute, async c => {
    const { slug, page } = c.req.valid('param')
    const { reader, no } = await wikiAt(c, slug)
    if (!reader) return no
    const view = await readPage(c.env, reader, page)
    return view ? c.json(view, 200) : refuse(c, 'not_found', NO_PAGE)
  })

  v1.openapi(addRoute, async c => {
    const { reader, no } = await wikiAt(c, c.req.valid('param').slug)
    if (!reader) return no
    const outcome = await addPage(c.env, reader, c.req.valid('json'))
    return 'refused' in outcome ? said(c, reader, outcome) : c.json(outcome, 201)
  })

  v1.openapi(saveRoute, async c => {
    const { slug } = c.req.valid('param')
    const { reader, no } = await wikiAt(c, slug)
    if (!reader) return no
    const { id, version, notesVersion, given, ...words } = c.req.valid('json')
    const outcome = await savePage(c.env, reader, words, { id, version, notesVersion, given })
    return 'refused' in outcome ? said(c, reader, outcome) : c.json(outcome, 200)
  })

  v1.openapi(hiddenRoute, async c => {
    const { slug, page } = c.req.valid('param')
    const { reader, no } = await wikiAt(c, slug)
    if (!reader) return no
    const outcome = await hidePage(c.env, reader, page, c.req.valid('json').hidden)
    return 'refused' in outcome ? said(c, reader, outcome) : c.json(outcome, 200)
  })

  v1.openapi(deleteRoute, async c => {
    const { slug } = c.req.valid('param')
    const { reader, no } = await wikiAt(c, slug)
    if (!reader) return no
    const outcome = await deletePage(c.env, reader, c.req.valid('json'))
    return 'refused' in outcome ? said(c, reader, outcome) : c.json({ ok: true as const }, 200)
  })

  v1.openapi(historyRoute, async c => {
    const { slug, page } = c.req.valid('param')
    const { reader, no } = await wikiAt(c, slug)
    if (!reader) return no
    const edits = await historyOf(c.env, reader, page)
    return edits ? c.json({ edits }, 200) : refuse(c, 'not_found', NO_PAGE)
  })

  v1.openapi(editRoute, async c => {
    const { slug, page, edit } = c.req.valid('param')
    const { reader, no } = await wikiAt(c, slug)
    if (!reader) return no
    const view = await readEdit(c.env, reader, page, edit)
    return view ? c.json(view, 200) : refuse(c, 'not_found', NO_PAGE)
  })

  v1.openapi(backRoute, async c => {
    const { slug, edit } = c.req.valid('param')
    const { reader, no } = await wikiAt(c, slug)
    if (!reader) return no
    const outcome = await putBackEdit(c.env, reader, edit, c.req.valid('json'))
    return 'refused' in outcome ? said(c, reader, outcome) : c.json(outcome, 200)
  })

  v1.openapi(pictureRoute, async c => {
    const { reader, no } = await wikiAt(c, c.req.valid('param').slug)
    if (!reader) return no
    const type = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
    if (!WIKI_PICTURE_TYPES.some(one => one === type))
      return refuse(c, 'unsupported', 'Kith.town keeps PNG, JPEG, WebP, GIF and AVIF pictures.')
    // Its length up front, so one too big is refused before it is read. A game site has read it whole.
    const read = otherDoor(c) ? await c.req.arrayBuffer() : undefined
    const length = read?.byteLength ?? Number(c.req.header('content-length'))
    if (!Number.isFinite(length) || length <= 0)
      return refuse(c, 'invalid', 'Send the picture with its length.')
    if (length > WIKI_PICTURE_BYTES) return refuse(c, 'invalid', 'That picture is over 10 MB.')
    try {
      const picture = read ?? (await c.req.arrayBuffer())
      const url = await upload(
        c.env,
        type,
        picture,
        reader.person,
        reader.campaignId,
        false,
        'page.media'
      )
      if (url) return c.json({ url }, 201)
    } catch (error) {
      if (error instanceof InvalidWords) return refuse(c, 'invalid', error.message)
      throw error
    }
    const message = 'Kith.town can’t keep files right now.'
    return c.json({ error: { code: 'internal' as const, message } }, 503)
  })
}
