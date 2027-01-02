import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { sessionFrom } from '../../console/session.ts'
import { CampaignSessions, CampaignTable } from './campaign-table-schema.ts'
import {
  Agenda,
  Campaign,
  CampaignSummary,
  Circle,
  Me,
  Poll,
  Seat,
  Session,
  orNull
} from './schemas.ts'
import { pollOf } from './polls.ts'
import { actorOf, answerDates, answerSession } from './writes.ts'
import { siteWrites } from './site-writes.ts'
import {
  Id,
  body,
  json,
  keepAliveOf,
  origin,
  refusal,
  refuse,
  refused,
  writeGuard,
  type V1Env,
  type Via
} from './http.ts'
import { sendCopiesAfter } from '../../sites/copies.ts'
import { circleFor, meFor } from './me.ts'
import { describeSites } from './site-contract.ts'
import { siteRoutes } from './site.ts'
import { inboxRoutes } from './inbox-routes.ts'
import { waitingRoutes } from './waiting.ts'
import { againRoutes } from './again-routes.ts'
import { makeOnRoutes } from './make-on-routes.ts'
import { pollSettleRoutes } from './poll-settle-routes.ts'
import { circleRoutes } from './circle-routes.ts'
import { discordPickRoutes } from './discord-pick-routes.ts'
import { tableRoutes } from './table-routes.ts'
import { campaignLifeRoutes } from './campaign-life-routes.ts'
import { campaignRoutes } from './campaign-routes.ts'
import { rosterRoutes } from './roster-routes.ts'
import { inviteRoutes } from './invite-routes.ts'
import { leaveRoutes } from './leave-routes.ts'
import { surveyRoutes } from './survey-routes.ts'
import { blockRoutes } from './block-routes.ts'
import { conductRoutes } from './conduct-routes.ts'
import { lineRoutes } from './line-routes.ts'
import { wikiRoutes } from './wiki-routes.ts'
import { surveyTemplateRoutes } from './survey-template-routes.ts'
import { accountRoutes } from './account-routes.ts'
import { availabilityRoutes } from './availability-routes.ts'
import { deviceRoutes } from './device-routes.ts'
import { dmRoutes } from './dm-routes.ts'
import { peopleRoutes } from './people-routes.ts'
import { recordRoutes } from './record-routes.ts'
import { makeCampaignRoutes } from './make-campaign-routes.ts'
import { circleAdminRoutes } from './circle-admin-routes.ts'
import { sessionChangeRoutes } from './session-change-routes.ts'
import { sessionRecordRoutes } from './session-record-routes.ts'
import { skipRoutes } from './skip-routes.ts'
import { sessionRoutes } from './session-routes.ts'
import { tableWritesRoutes } from './table-writes-routes.ts'
import {
  agendaOf,
  campaignOf,
  campaignTableOf,
  campaignsOf,
  rosterOf,
  sessionOf,
  sessionsOf
} from './campaigns.ts'

/**
 * `/api/v1`: Kith's API, one service layer with three doors (the plan:
 * https://claude.ai/artifact/4d1rstRsEW9QXZA8A9h2ZS). This is the first door,
 * kith.town's own, behind the sign-in cookie; the gateway (phase 12) and the
 * bearer door (phase 13) pass a viewer to the same functions.
 *
 * Every answer is for the viewer and filtered by `src/hub/visibility.ts`: the
 * id comes off the cookie, never off the request. `/v1` changes only by
 * addition; a removal is `/v2`.
 */
const meRoute = createRoute({
  method: 'get',
  path: '/me',
  summary: 'Who you are, and your circles with your role in each',
  responses: {
    200: { content: { 'application/json': { schema: Me } }, description: 'You' },
    401: refusal('Not signed in')
  }
})

const circleRoute = createRoute({
  method: 'get',
  path: '/circles/{id}',
  summary: 'One of your circles',
  request: { params: z.object({ id: z.string().min(1).max(80) }) },
  responses: {
    200: { content: { 'application/json': { schema: Circle } }, description: 'The circle' },
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    404: refusal('Not one of your circles')
  }
})

const agendaRoute = createRoute({
  method: 'get',
  path: '/me/agenda',
  summary: 'Every session on your calendar for the next six weeks, with your answer',
  responses: { 200: json(Agenda, 'Your agenda'), 401: refusal('Not signed in') }
})

const campaignsRoute = createRoute({
  method: 'get',
  path: '/campaigns',
  summary: 'The campaigns you sit at or run',
  responses: {
    200: json(z.object({ campaigns: z.array(CampaignSummary) }), 'Your campaigns'),
    401: refusal('Not signed in')
  }
})

const campaignRoute = createRoute({
  method: 'get',
  path: '/campaigns/{id}',
  summary: 'One campaign you can see, and what you may do at it',
  request: { params: Id },
  responses: {
    200: json(Campaign, 'The campaign'),
    400: refusal('A malformed id'),
    404: refusal('Not one you can see')
  }
})

const rosterRoute = createRoute({
  method: 'get',
  path: '/campaigns/{id}/roster',
  summary: 'Its seats: people for those at the table, characters for everybody who can see it',
  request: { params: Id },
  responses: {
    200: json(z.object({ roster: z.array(Seat) }), 'The roster, GMs first'),
    400: refusal('A malformed id'),
    404: refusal('Not one you can see')
  }
})

const campaignSessionsRoute = createRoute({
  method: 'get',
  path: '/campaigns/{id}/sessions',
  summary: 'Its coming sessions with their answers, and the ones played (signed in only)',
  request: { params: Id },
  responses: {
    200: json(CampaignSessions, 'Its sessions'),
    400: refusal('A malformed id'),
    404: refusal('Not one you can see')
  }
})

const campaignTableRoute = createRoute({
  method: 'get',
  path: '/campaigns/{id}/table',
  summary: 'The campaign and its sessions in one answer, for a game site’s panel',
  request: { params: Id },
  responses: {
    200: json(CampaignTable, 'The campaign and its sessions'),
    400: refusal('A malformed id'),
    404: refusal('Not one you can see')
  }
})

const sessionRoute = createRoute({
  method: 'get',
  path: '/sessions/{id}',
  summary: 'One session and who has answered, for the people in its campaign',
  request: { params: Id },
  responses: {
    200: json(Session, 'The session'),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    404: refusal('Not one in your campaign')
  }
})

const pollRoute = createRoute({
  method: 'get',
  path: '/polls/{id}',
  summary: 'A date poll: its dates, how many can make each, and your answers',
  request: { params: Id },
  responses: {
    200: json(Poll, 'The poll'),
    400: refusal('A malformed id'),
    404: refusal('Not one you can see')
  }
})

const rsvpRoute = createRoute({
  method: 'put',
  path: '/sessions/{id}/rsvp',
  middleware: [writeGuard] as const,
  summary: 'Say whether you can make a session, as its attendance buttons do',
  request: {
    params: Id,
    ...body(
      z.object({
        intent: z.enum(['in', 'out', 'maybe']),
        note: z
          .string()
          .max(500)
          .optional()
          .openapi({ description: 'A line beside your answer; empty takes it off.' }),
        startsAt: z.number().int().optional().openapi({
          description:
            'The date you were shown: news that the session moved to it is then read. Your answer counts either way.'
        })
      })
    )
  },
  responses: {
    200: json(
      z.object({
        intent: z.enum(['in', 'out', 'maybe']),
        session: orNull(Session).openapi({
          description: 'Null when you may answer it but not read it back.'
        })
      }),
      'Your answer, saved, and the session with it'
    ),
    400: refusal('Not an answer'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a session in your campaign'),
    409: refusal('It has stopped taking answers'),
    415: refusal('Not JSON')
  }
})

const pollResponseRoute = createRoute({
  method: 'put',
  path: '/polls/{id}/response',
  middleware: [writeGuard] as const,
  summary: 'The dates you can make, all at once; an empty list is none of them',
  request: { params: Id, ...body(z.object({ dates: z.array(z.string().max(80)).max(50) })) },
  responses: {
    200: json(Poll, 'The poll, with your answers'),
    400: refusal('Not a list of dates'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a poll asked of you'),
    409: refusal('It has stopped taking answers'),
    415: refusal('Not JSON')
  }
})

/**
 * Who is asking, for one door. kith.town's own reads the sign-in cookie; the
 * gateway names the viewer its sister site signed in (`src/gateway/`).
 */
export interface V1Door {
  via: Via
  viewer(c: Context<V1Env>): Promise<string | undefined>
}

const SITE_DOOR: V1Door = {
  via: 'site',
  viewer: async c => (await sessionFrom(c.env, c.req.header('cookie'), new Date()))?.userId
}

export function v1Routes(door: V1Door = SITE_DOOR) {
  const v1 = new OpenAPIHono<V1Env>({
    defaultHook: (result, c) => {
      if (!result.success) {
        return c.json(
          {
            error: {
              code: 'invalid' as const,
              // An address (an id, a code) is somebody's link, so a bad one gets words, not its rule.
              message:
                result.target === 'param'
                  ? 'That link is cut off or mistyped.'
                  : (result.error.issues[0]?.message ?? 'Bad request.')
            }
          },
          400
        )
      }
      return undefined
    }
  })

  // Only who is asking. Whether they run a circle is asked per circle, where
  // a route needs it, never for every request.
  v1.use('*', async (c, next) => {
    c.set('via', door.via)
    c.set('userId', await door.viewer(c))
    await next()
    // Whatever a write changed about a campaign, its game sites have right after its answer
    // (`src/sites/copies.ts`); the clock sends what this one didn't.
    const keepAlive = keepAliveOf(c)
    if (keepAlive && c.res.ok && c.req.method !== 'GET' && c.req.method !== 'HEAD')
      sendCopiesAfter(c.env, keepAlive)
  })

  v1.onError((error, c) => {
    // A body that isn't JSON at all, or any other refusal Hono raises, is the caller's mistake, not Kith's.
    if (error instanceof HTTPException && error.status < 500) {
      return c.json(
        {
          error: {
            code: 'invalid' as const,
            message: error.status === 400 ? 'Send a JSON body.' : error.message || 'Bad request.'
          }
        },
        error.status
      )
    }
    console.error('v1 failed', c.req.method, c.req.path, error)
    return refuse(c, 'internal', 'Something went wrong on Kith.town’s side.')
  })

  v1.openapi(meRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const me = await meFor(c.env, userId)
    if (!me) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json(me, 200)
  })

  v1.openapi(circleRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const circle = await circleFor(c.env, c.req.valid('param').id, userId)
    // Somebody else's circle and no circle at all answer the same.
    if (!circle) return refuse(c, 'not_found', 'This circle is gone.')
    return c.json(circle, 200)
  })

  v1.openapi(agendaRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json(await agendaOf(c.env, userId, new Date()), 200)
  })

  v1.openapi(campaignsRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json({ campaigns: await campaignsOf(c.env, userId) }, 200)
  })

  v1.openapi(campaignRoute, async c => {
    const campaign = await campaignOf(
      c.env,
      c.req.valid('param').id,
      c.get('userId'),
      origin(c),
      new Date()
    )
    if (!campaign) return refuse(c, 'not_found', 'This campaign isn’t yours to see, or it’s gone.')
    return c.json(campaign, 200)
  })

  v1.openapi(rosterRoute, async c => {
    const roster = await rosterOf(
      c.env,
      c.req.valid('param').id,
      c.get('userId'),
      origin(c),
      new Date()
    )
    if (!roster) return refuse(c, 'not_found', 'This campaign isn’t yours to see, or it’s gone.')
    return c.json({ roster }, 200)
  })

  v1.openapi(campaignSessionsRoute, async c => {
    const sessions = await sessionsOf(
      c.env,
      c.req.valid('param').id,
      c.get('userId'),
      origin(c),
      new Date()
    )
    if (!sessions) return refuse(c, 'not_found', 'This campaign isn’t yours to see, or it’s gone.')
    return c.json(sessions, 200)
  })

  v1.openapi(campaignTableRoute, async c => {
    const table = await campaignTableOf(
      c.env,
      c.req.valid('param').id,
      c.get('userId'),
      origin(c),
      new Date()
    )
    if (!table) return refuse(c, 'not_found', 'This campaign isn’t yours to see, or it’s gone.')
    return c.json(table, 200)
  })

  v1.openapi(sessionRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const session = await sessionOf(c.env, c.req.valid('param').id, userId)
    if (!session) return refuse(c, 'not_found', 'This session isn’t yours to see, or it’s gone.')
    return c.json(session, 200)
  })

  v1.openapi(pollRoute, async c => {
    const poll = await pollOf(c.env, c.req.valid('param').id, c.get('userId'))
    if (!poll) return refuse(c, 'not_found', 'This poll isn’t yours to see, or it’s gone.')
    return c.json(poll, 200)
  })

  v1.openapi(rsvpRoute, async c => {
    const actor = await actorOf(c.env, c.get('userId')!)
    if (!actor) return refuse(c, 'unauthenticated', 'Sign in first.')
    const { id } = c.req.valid('param')
    const { intent, note, startsAt } = c.req.valid('json')
    const outcome = await answerSession(c.env, id, actor, intent, note, startsAt)
    if ('refused' in outcome) return refused(c, outcome)
    // Saved either way; who may answer (atTable) is wider than who may read it back (sessionOf).
    return c.json({ intent, session: (await sessionOf(c.env, id, actor.person)) ?? null }, 200)
  })

  v1.openapi(pollResponseRoute, async c => {
    const actor = await actorOf(c.env, c.get('userId')!)
    if (!actor) return refuse(c, 'unauthenticated', 'Sign in first.')
    const { id } = c.req.valid('param')
    const outcome = await answerDates(c.env, id, actor, c.req.valid('json').dates)
    if ('refused' in outcome) return refused(c, outcome)
    const poll = await pollOf(c.env, id, actor.person)
    if (!poll) return refuse(c, 'not_found', 'This poll isn’t yours to see, or it’s gone.')
    return c.json(poll, 200)
  })

  inboxRoutes(v1)
  waitingRoutes(v1)
  againRoutes(v1)
  pollSettleRoutes(v1)
  tableRoutes(v1)
  campaignRoutes(v1)
  campaignLifeRoutes(v1)
  makeOnRoutes(v1)
  rosterRoutes(v1)
  inviteRoutes(v1)
  leaveRoutes(v1)
  recordRoutes(v1)
  surveyRoutes(v1)
  surveyTemplateRoutes(v1)
  lineRoutes(v1)
  wikiRoutes(v1)
  blockRoutes(v1)
  conductRoutes(v1)
  dmRoutes(v1)
  deviceRoutes(v1)
  availabilityRoutes(v1)
  accountRoutes(v1)
  peopleRoutes(v1)
  makeCampaignRoutes(v1)
  circleAdminRoutes(v1)
  sessionRoutes(v1)
  sessionChangeRoutes(v1)
  sessionRecordRoutes(v1)
  skipRoutes(v1)
  tableWritesRoutes(v1)
  circleRoutes(v1)
  discordPickRoutes(v1)
  siteRoutes(v1)
  siteWrites(v1)
  describeSites(v1)

  v1.doc31('/openapi.json', {
    openapi: '3.1.0',
    info: {
      title: 'Kith.town API',
      version: '1',
      description: 'Your games on Kith.town: people, time and words.'
    },
    servers: [
      { url: 'https://kith.town/api/v1', description: 'kith.town, signed in with its cookie' }
    ]
  })

  // Anything else under /v1 is a JSON 404, never the site's page.
  v1.all('*', c => refuse(c, 'not_found', 'No such route.'))

  return v1
}
