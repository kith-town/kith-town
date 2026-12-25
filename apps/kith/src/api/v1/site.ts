import { campaignToRun } from './table-routes.ts'
import { isPlaced } from './placed.ts'
import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { FIRST_CIRCLE_ID, HOME_CIRCLE, circleOf } from '../../circles/index.ts'
import { db, schema } from '../../db/index.ts'
import { and, eq, isNull, ne, or } from 'drizzle-orm'
import { SITE_COPY } from '../../site-copy.ts'
import { agendaFor } from '../../hub/agenda.ts'
import { pastAgenda } from '../../hub/past-agenda.ts'
import { catalog } from '../../hub/catalog.ts'
import { gamesFor, homeBase } from '../../hub/home-base.ts'
import { linksFor, pageFor, pagesFor } from '../../hub/knowledge.ts'
import { listingFor, openListings } from '../../hub/listings.ts'
import { isMemberOf } from '../../hub/membership.ts'
import { personFrom } from '../../hub/people.ts'
import { publicCampaigns } from '../../hub/public-campaigns.ts'
import { serverStatusFor } from '../../hub/server-invite.ts'
import { meFor } from './me.ts'
import { tablesOf } from './table-routes.ts'
import { siteViewer } from './viewer.ts'
import { runsCircle } from '../../hub/visibility.ts'
import { json, origin, otherDoor, refusal, refuse, type V1Env } from './http.ts'
import type { Context } from 'hono'
import {
  Agenda,
  CatalogEntry,
  Copy,
  HomeBase,
  Listing,
  Page,
  PublicCampaign,
  TableView
} from './schemas.ts'
import { GameSummary } from './game-summary.ts'
import { PastAgenda } from './agenda-schema.ts'
import { SiteSession } from './session-schema.ts'

/**
 * kith.town's own views under `/v1` (p10/5): what the site's pages read, in
 * the shapes they render, from the same functions the old `/api/hub` called. The site
 * is the home circle's until the dashboard spans circles (phase 11), so the
 * viewer here is the home circle's, as it always was on the site.
 */

const unixNow = () => Math.floor(Date.now() / 1000)
const TableKind = z.enum(['campaign'])
const TableParams = z.object({ kind: TableKind, id: z.string().min(1).max(80) })

const sessionRoute = createRoute({
  method: 'get',
  path: '/session',
  summary: 'Who is looking, for the site’s chrome; anybody may ask',
  responses: { 200: json(SiteSession, 'Signed in or not') }
})

const listingsRoute = createRoute({
  method: 'get',
  path: '/listings',
  summary: 'Every open campaign you may see',
  responses: {
    200: json(z.object({ asOf: z.number().int(), listings: z.array(Listing) }), 'Open campaigns')
  }
})

const listingRoute = createRoute({
  method: 'get',
  path: '/listings/{kind}/{id}',
  summary: 'One campaign’s listing',
  request: { params: TableParams },
  responses: {
    200: json(z.object({ asOf: z.number().int(), listing: Listing }), 'The listing'),
    400: refusal('Not a kind of campaign'),
    404: refusal('Not one you can see')
  }
})

const tableRoute = createRoute({
  method: 'get',
  path: '/tables/{kind}/{id}',
  summary: 'A campaign’s own page: its listing, links and knowledge pages',
  request: { params: TableParams },
  responses: {
    200: json(TableView, 'The campaign'),
    400: refusal('Not a kind of campaign'),
    404: refusal('Not one you can see')
  }
})

const pageRoute = createRoute({
  method: 'get',
  path: '/tables/{kind}/{id}/pages/{slug}',
  summary: 'One knowledge page of a campaign',
  request: { params: TableParams.extend({ slug: z.string().min(1).max(120) }) },
  responses: {
    200: json(z.object({ page: Page }), 'The page'),
    400: refusal('Not a kind of campaign'),
    404: refusal('Not one you can see')
  }
})

const gamesRoute = createRoute({
  method: 'get',
  path: '/games',
  summary: 'The game catalog: what the group plays, not who or when',
  responses: { 200: json(z.object({ games: z.array(CatalogEntry) }), 'The catalog') }
})

const copyRoute = createRoute({
  method: 'get',
  path: '/copy',
  summary: 'The site’s own words, by slug, as kept in Kith.town’s code',
  responses: { 200: json(z.object({ copy: z.record(z.string(), Copy) }), 'The copy') }
})

/**
 * A circle's own public page (`/c/<slug>` on the site): its name and the
 * games of it you may see, with a count of the rest. A test circle has none.
 */
export const CirclePage = z
  .object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    games: z.array(GameSummary),
    hidden: z.number().int().openapi({
      description: 'Its other live members-only campaigns, which show only to the people in them.'
    })
  })
  .openapi('CirclePage')

const circlePageRoute = createRoute({
  method: 'get',
  path: '/circle-pages/{slug}',
  summary: 'A circle’s public page: the games of it you may see',
  // A name's slug is up to 80, and a taken one gains `-xxxxxx` (makeCircle).
  request: { params: z.object({ slug: z.string().min(1).max(120) }) },
  responses: {
    200: json(z.object({ asOf: z.number().int(), circle: CirclePage }), 'The circle'),
    400: refusal('A malformed slug'),
    404: refusal('No circle here')
  }
})

const homesRoute = createRoute({
  method: 'get',
  path: '/homes',
  summary: 'One card per game you may see',
  responses: {
    200: json(z.object({ asOf: z.number().int(), games: z.array(GameSummary) }), 'The games')
  }
})

const homeRoute = createRoute({
  method: 'get',
  path: '/homes/{slug}',
  summary: 'One game’s home base',
  request: { params: z.object({ slug: z.string().min(1).max(80) }) },
  responses: {
    200: json(z.object({ asOf: z.number().int(), home: HomeBase }), 'The home base'),
    400: refusal('A malformed slug'),
    404: refusal('Not one you can see')
  }
})

const publicAgendaRoute = createRoute({
  method: 'get',
  path: '/agenda',
  summary:
    "The next six weeks: every session anybody may see (public, the default), or only your own campaigns' (mine)",
  request: { query: z.object({ scope: z.enum(['public', 'mine']).optional() }) },
  responses: { 200: json(Agenda, 'The agenda') }
})

/** The longest stretch of the past one request reads: a month, with room for a change of clocks. */
const PAST_SECONDS = 32 * 86_400

const pastAgendaRoute = createRoute({
  method: 'get',
  path: '/agenda/past',
  summary: 'What your own campaigns have played between two moments, a month at most',
  request: {
    query: z
      .object({ from: z.coerce.number().int(), to: z.coerce.number().int() })
      .refine(({ from, to }) => from < to && to - from <= PAST_SECONDS, {
        message: 'Ask for a month at most.'
      })
  },
  responses: {
    200: json(PastAgenda, 'The sessions, oldest first'),
    400: refusal('No such stretch of time, or more than a month'),
    401: refusal('Not signed in')
  }
})

const directoryRoute = createRoute({
  method: 'get',
  path: '/directory/campaigns',
  summary: 'The campaigns running or signing up, as a stranger sees them, for other sites to list',
  responses: {
    200: json(
      z.object({ asOf: z.number().int(), campaigns: z.array(PublicCampaign) }),
      'The campaigns'
    )
  }
})

const directoryCampaignRoute = createRoute({
  method: 'get',
  path: '/directory/campaigns/{slug}',
  summary: 'One campaign from the directory: what its campaign card shows, for any site to embed',
  request: { params: z.object({ slug: z.string().min(1).max(80) }) },
  responses: {
    200: json(z.object({ asOf: z.number().int(), campaign: PublicCampaign }), 'The campaign'),
    400: refusal('A malformed slug'),
    404: refusal('Not in the directory: unknown, members-only, paused or over')
  }
})

export function siteRoutes(v1: OpenAPIHono<V1Env>): void {
  // The hub lists every circle's tables, so it asks which circles the viewer runs (phase 14).
  // Its role lookups run behind the answer, kept alive past it so their answers are stored for next time.
  const viewer = (c: Context<V1Env>) => siteViewer(c.env, c.get('userId'))

  v1.openapi(sessionRoute, async c => {
    const userId = c.get('userId')
    const user = userId
      ? await db(c.env).select().from(schema.users).where(eq(schema.users.id, userId)).get()
      : undefined
    if (!user) return c.json({ signedIn: false as const }, 200)
    // What the dashboard's menu shows, by the rules its own lists answer with, so it is drawn once.
    const [tables, me, placed, { organiser }, server] = await Promise.all([
      tablesOf(c.env, user.id),
      meFor(c.env, user.id),
      isPlaced(c.env, user.id),
      siteViewer(c.env, user.id),
      // The site's own server: the first circle's. A table elsewhere carries its own invite on its listing.
      serverStatusFor(c.env, user.id, HOME_CIRCLE)
    ])
    return c.json(
      SiteSession.parse({
        signedIn: true,
        user: personFrom(user),
        discord: user.discordId !== null,
        // Where somebody is, roughly: for the site's own pages, not a game site or an API token.
        ...(otherDoor(c) ? {} : { timezone: user.timezone }),
        ...(!otherDoor(c) && user.emailReminders === 1 && user.timezone === null
          ? { emailTimezone: user.emailTimezone }
          : {}),
        organiser,
        ...server,
        runsTable: tables.length > 0,
        circlesRun: (me?.circles ?? []).filter(circle => circle.role !== 'member').length,
        placed
      }),
      200
    )
  })

  v1.openapi(listingsRoute, async c => {
    const listings = await openListings(c.env, await viewer(c))
    return c.json({ asOf: unixNow(), listings: listings.map(l => Listing.parse(l)) }, 200)
  })

  v1.openapi(listingRoute, async c => {
    const { kind, id } = c.req.valid('param')
    const listing = await listingFor(c.env, kind, id, await viewer(c))
    // Not there and not yours to see are the same answer, so a guess learns nothing.
    if (!listing) return refuse(c, 'not_found', 'This campaign isn’t public, or it’s gone.')
    return c.json({ asOf: unixNow(), listing: Listing.parse(listing) }, 200)
  })

  v1.openapi(tableRoute, async c => {
    const { kind, id } = c.req.valid('param')
    const v = await viewer(c)
    const listing = await listingFor(c.env, kind, id, v)
    if (!listing) return refuse(c, 'not_found', 'You can’t open this campaign, or it’s gone.')
    const member = await isMemberOf(c.env, kind, id, v.userId)
    return c.json(
      TableView.parse({
        listing,
        member,
        // Its GMs write its links too, as the writes let them.
        canEdit: Boolean(await campaignToRun(c.env, id, v.userId)),
        links: await linksFor(c.env, kind, id, v, member, listing.circle.id),
        pages: await pagesFor(c.env, { id, circleId: listing.circle.id }, v.userId)
      }),
      200
    )
  })

  v1.openapi(pageRoute, async c => {
    const { kind, id, slug } = c.req.valid('param')
    const v = await viewer(c)
    const missing = 'You can’t open this page, or it’s gone.'
    const listing = await listingFor(c.env, kind, id, v)
    if (!listing) return refuse(c, 'not_found', missing)
    const page = await pageFor(c.env, { id, circleId: listing.circle.id }, slug, v.userId)
    return page ? c.json({ page: Page.parse(page) }, 200) : refuse(c, 'not_found', missing)
  })

  v1.openapi(gamesRoute, async c => {
    const games = await catalog(c.env, await viewer(c))
    return c.json({ games: games.map(g => CatalogEntry.parse(g)) }, 200)
  })

  v1.openapi(copyRoute, c => c.json({ copy: SITE_COPY }, 200))

  v1.openapi(homesRoute, async c => {
    const games = await gamesFor(c.env, await viewer(c))
    return c.json({ asOf: unixNow(), games: games.map(g => GameSummary.parse(g)) }, 200)
  })

  v1.openapi(circlePageRoute, async c => {
    const circle = await db(c.env)
      .select({
        id: schema.circles.id,
        name: schema.circles.name,
        slug: schema.circles.slug,
        staging: schema.circles.staging
      })
      .from(schema.circles)
      .where(eq(schema.circles.slug, c.req.valid('param').slug))
      .get()
    // A test circle is never public: it answers as if it weren't there.
    if (!circle || circle.staging === 1) return refuse(c, 'not_found', 'This circle is gone.')
    const games = await gamesFor(c.env, await viewer(c), new Date(), circle.id)
    // Counted: its live members-only tables, which their own players see. An
    // organisers-only one is still being planned, and stays unmentioned.
    const live = await db(c.env)
      .select({ id: schema.campaigns.id, circleId: schema.campaigns.circleId })
      .from(schema.campaigns)
      .where(
        and(
          circle.id === FIRST_CIRCLE_ID
            ? or(eq(schema.campaigns.circleId, circle.id), isNull(schema.campaigns.circleId))
            : eq(schema.campaigns.circleId, circle.id),
          eq(schema.campaigns.staging, 0),
          isNull(schema.campaigns.offAt),
          eq(schema.campaigns.visibility, 'members'),
          ne(schema.campaigns.state, 'CONCLUDED')
        )
      )
      .all()
    const shown = new Set(games.map(g => g.slug))
    const hidden = live.filter(row => circleOf(row) === circle.id && !shown.has(row.id)).length
    return c.json(
      {
        asOf: unixNow(),
        circle: {
          id: circle.id,
          name: circle.name,
          slug: circle.slug,
          games: games.map(g => GameSummary.parse(g)),
          hidden
        }
      },
      200
    )
  })

  v1.openapi(homeRoute, async c => {
    const home = await homeBase(
      c.env,
      c.req.valid('param').slug,
      await viewer(c),
      origin(c),
      new Date(),
      !otherDoor(c)
    )
    if (!home) return refuse(c, 'not_found', 'You can’t open this game, or it’s gone.')
    return c.json({ asOf: unixNow(), home: HomeBase.parse(home) }, 200)
  })

  v1.openapi(publicAgendaRoute, async c => {
    const agenda = await agendaFor(
      c.env,
      await viewer(c),
      c.req.valid('query').scope ?? 'public',
      new Date()
    )
    return c.json(Agenda.parse(agenda), 200)
  })

  v1.openapi(pastAgendaRoute, async c => {
    const person = c.get('userId')
    if (!person) return refuse(c, 'unauthenticated', 'Sign in first.')
    const { from, to } = c.req.valid('query')
    return c.json(
      { asOf: unixNow(), ...(await pastAgenda(c.env, person, from, to, new Date())) },
      200
    )
  })

  /**
   * The same for every caller, whatever cookie it sends, so it may be cached
   * anywhere and read from any origin (src/hub/public-campaigns.ts).
   */
  v1.openapi(directoryRoute, async c =>
    c.json(await directory(c.env, origin(c)), 200, DIRECTORY_HEADERS)
  )

  // Any site may ask, so its refusals (404, a malformed slug's 400) are readable from anywhere too.
  v1.use('/directory/campaigns/:slug', async (c, next) => {
    await next()
    c.res.headers.set('Access-Control-Allow-Origin', '*')
  })

  /** One entry of that list, read the same way, so a card never shows more than the list does. */
  v1.openapi(directoryCampaignRoute, async c => {
    const campaign = await directoryCampaign(c.env, origin(c), c.req.valid('param').slug)
    if (!campaign) return refuse(c, 'not_found', 'Kith.town shows no campaign here to the public.')
    return c.json({ asOf: unixNow(), campaign }, 200, DIRECTORY_HEADERS)
  })
}

/** One campaign of the public directory by its slug, or none. */
export async function directoryCampaign(
  env: V1Env['Bindings'],
  here: string,
  slug: string
): Promise<z.infer<typeof PublicCampaign> | null> {
  const found = (await publicCampaigns(env, here)).find(p => p.slug === slug)
  return found ? PublicCampaign.parse(found) : null
}

/** The public campaigns list and its headers, shared with the one address left of `/api/hub` (src/http/app.ts). */
export const DIRECTORY_HEADERS = {
  'Cache-Control': 'public, max-age=300',
  'Access-Control-Allow-Origin': '*'
}

export async function directory(env: V1Env['Bindings'], here: string) {
  const campaigns = await publicCampaigns(env, here)
  return { asOf: unixNow(), campaigns: campaigns.map(p => PublicCampaign.parse(p)) }
}
