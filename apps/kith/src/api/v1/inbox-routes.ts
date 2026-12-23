import type { PersonId } from '../../people.ts'
import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import type { HeldSignup } from '../../hub/held-signups.ts'
import { letIn, namedFor, requestOf, turnAway } from '../../hub/server-door.ts'
import { HOME_CIRCLE } from '../../circles/index.ts'
import { writeRecap } from '../../logs/recap.ts'
import { answerGone } from '../../site-gone.ts'
import { loadProjectionTarget } from '../../projection/target.ts'
import { decide, siteDecisionWords } from '../../sessions/gm-call.ts'
import type { Env } from '../../env.ts'
import { Id, body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { inboxOf, markSuggestionFor, mayAnswerDoor } from './inbox.ts'
import { readSessionNews } from './inbox-news.ts'
import { Inbox } from './inbox-schemas.ts'

/**
 * The inbox and the answers it gives in place. Each answer is the same
 * function the DM's buttons call, so the rules (who may, what happens next,
 * what reaches the table) hold whichever door it came through.
 */
const inboxRoute = createRoute({
  method: 'get',
  path: '/me/inbox',
  summary: 'Everything waiting on you, newest first',
  responses: { 200: json(Inbox, 'Your inbox'), 401: refusal('Not signed in') }
})

const gmCallRoute = createRoute({
  method: 'post',
  path: '/sessions/{id}/gm-call',
  middleware: [writeGuard] as const,
  summary:
    'Answer an evening that is on hold: play without them, find another date, or call it off',
  request: {
    params: Id,
    ...body(
      z.object({
        choice: z.enum(['cancel', 'move', 'play']),
        startsAt: z.number().int().openapi({
          description: 'The date you were asked about; a session that has moved since is refused.'
        }),
        out: z.string().optional().openapi({
          description:
            'To play without them: the `outKey` you were shown. Refused when somebody else is out since.'
        })
      })
    )
  },
  responses: {
    200: json(
      z.object({ outcome: z.enum(['cancelled', 'moving', 'playing']), message: z.string() }),
      'Done'
    ),
    400: refusal('Not an answer'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a session you run'),
    409: refusal('Nothing to decide any more'),
    415: refusal('Not JSON')
  }
})

const doorRoute = createRoute({
  method: 'put',
  path: '/door/{id}',
  middleware: [writeGuard] as const,
  summary: 'Let somebody waiting at the door into the server, or turn them away',
  request: {
    params: Id,
    ...body(
      z.object({
        answer: z.enum(['let-in', 'turn-away']),
        circleId: z
          .string()
          .min(1)
          .max(80)
          .optional()
          .openapi({ description: 'Whose server’s door: the first circle’s when left out.' })
      })
    )
  },
  responses: {
    200: json(
      z.object({
        outcome: z.enum(['let-in', 'turned-away', 'unchanged']),
        inviteUrl: z
          .string()
          .nullable()
          .openapi({ description: 'Their invite, to pass on by hand when their DMs are closed.' }),
        kept: z.array(z.string()).openapi({
          description:
            'Turned away: the campaigns, by name, that had stopped taking changes and so keep their place.'
        })
      }),
      'Answered'
    ),
    400: refusal('Not an answer'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Nobody waiting that you may answer'),
    409: refusal('Answered already, Discord would not make an invite, or they are already in'),
    415: refusal('Not JSON')
  }
})

const recapRoute = createRoute({
  method: 'post',
  path: '/sessions/{id}/recap',
  middleware: [writeGuard] as const,
  summary: 'Write up a session you ran; it is posted in the session’s thread',
  request: { params: Id, ...body(z.object({ body: z.string().max(4000) })) },
  responses: {
    201: json(z.object({ body: z.string() }), 'Written'),
    400: refusal('Nothing to write down'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a session you ran'),
    415: refusal('Not JSON')
  }
})

const suggestionRoute = createRoute({
  method: 'put',
  path: '/suggestions/{id}',
  middleware: [writeGuard] as const,
  summary: 'Mark a suggestion read, or new again',
  request: { params: Id, ...body(z.object({ read: z.boolean() })) },
  responses: {
    200: json(z.object({ read: z.boolean() }), 'Marked'),
    400: refusal('Not an answer'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a suggestion you may read'),
    415: refusal('Not JSON')
  }
})

const newsRoute = createRoute({
  method: 'post',
  path: '/sessions/{id}/news-read',
  middleware: [writeGuard] as const,
  summary: 'Say you have read that a session moved or is off, so it leaves your inbox',
  request: { params: Id, ...body(z.object({ newsId: z.string().min(1).max(80) })) },
  responses: {
    200: json(z.object({ read: z.literal(true) }), 'Read'),
    400: refusal('Not an answer'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('No such news in your inbox'),
    415: refusal('Not JSON')
  }
})

const goneRoute = createRoute({
  method: 'post',
  path: '/campaigns/{id}/site-gone',
  middleware: [writeGuard] as const,
  summary: 'Conclude or keep a campaign that was deleted on its game site',
  request: { params: Id, ...body(z.object({ answer: z.enum(['conclude', 'keep']) })) },
  responses: {
    200: json(z.object({ concluded: z.boolean() }), 'Answered'),
    400: refusal('Not an answer'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Nothing of yours to answer'),
    415: refusal('Not JSON')
  }
})

/** Words written for a Discord DM, as plain text: bold and code marks off, markdown escapes undone. */
const plain = (words: string) =>
  // One pass, so an escaped mark in a title stays and only Kith's own marks go.
  words.replace(/\\([*_`~|\\])|\*\*|`/g, (_mark, escaped: string | undefined) => escaped ?? '')

export function inboxRoutes(v1: OpenAPIHono<V1Env>): void {
  v1.openapi(inboxRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json(Inbox.parse(await inboxOf(c.env, userId, new Date())), 200)
  })

  v1.openapi(goneRoute, async c => {
    const concluded = c.req.valid('json').answer === 'conclude'
    const { id } = c.req.valid('param')
    if (!(await answerGone(c.env, id, c.get('userId')!, concluded)))
      return refuse(c, 'not_found', 'That campaign is not waiting on you any more.')
    return c.json({ concluded }, 200)
  })

  v1.openapi(gmCallRoute, async c => {
    const { id } = c.req.valid('param')
    const { choice, startsAt, out } = c.req.valid('json')
    const result = await decide(c.env, {
      sessionId: id,
      choice,
      startsAt,
      out,
      actorId: c.get('userId')!
    })
    const message = plain(siteDecisionWords(await loadProjectionTarget(c.env, id), result))
    const { outcome } = result
    if (outcome === 'cancelled' || outcome === 'moving' || outcome === 'playing')
      return c.json({ outcome, message }, 200)
    // Somebody else's session and no session answer the same, as on every read.
    if (result.outcome === 'not-gm' || result.outcome === 'gone')
      return refuse(c, 'not_found', 'No such session.')
    return refuse(c, 'conflict', message)
  })

  v1.openapi(doorRoute, async c => {
    const userId = c.get('userId')!
    const { id } = c.req.valid('param')
    const { answer, circleId = HOME_CIRCLE } = c.req.valid('json')
    if (!(await mayAnswerDoor(c.env, userId, id, circleId)))
      return refuse(c, 'not_found', 'Nobody by that id is waiting.')
    // Answered already, maybe by somebody else from their own inbox or DM:
    // say so rather than overturn it, as the DM's buttons do. Kith letting
    // somebody in as they signed up is not an answer, so it can still be
    // turned away.
    const standing = await requestOf(c.env, id, circleId)
    const kithLetIn =
      standing?.state === 'approved' && standing.decidedBy === null && answer === 'turn-away'
    if (standing && standing.state !== 'pending' && !kithLetIn) {
      return refuse(
        c,
        'conflict',
        standing.state === 'approved'
          ? 'They have already been let in.'
          : 'They have already been turned away.'
      )
    }
    const decision =
      answer === 'let-in'
        ? await letIn(c.env, id, circleId, userId)
        : await turnAway(c.env, id, circleId, userId)
    switch (decision.outcome) {
      case 'no-such-request':
        return refuse(c, 'not_found', 'Nobody by that id is waiting.')
      case 'no-invite':
        return refuse(c, 'conflict', decision.reason)
      case 'already-joined':
        return refuse(c, 'conflict', 'They’re already in the server.')
      case 'turned-away':
        return c.json(
          {
            outcome: decision.outcome,
            inviteUrl: null,
            kept: await keptNames(c.env, c.get('userId')!, decision.kept)
          },
          200
        )
      default:
        return c.json({ outcome: decision.outcome, inviteUrl: decision.inviteUrl, kept: [] }, 200)
    }
  })

  v1.openapi(recapRoute, async c => {
    const outcome = await writeRecap(c.env, {
      sessionId: c.req.valid('param').id,
      authorId: c.get('userId')!,
      body: c.req.valid('json').body
    })
    switch (outcome.outcome) {
      case 'written':
        return c.json({ body: outcome.body }, 201)
      case 'nothing-written':
        return refuse(c, 'invalid', 'Nothing to write down.')
      default:
        return refuse(c, 'not_found', 'No such session.')
    }
  })

  v1.openapi(newsRoute, async c => {
    const { id } = c.req.valid('param')
    const { newsId } = c.req.valid('json')
    const now = Math.floor(Date.now() / 1000)
    if (!(await readSessionNews(c.env, c.get('userId')!, id, newsId, now)))
      return refuse(c, 'not_found', 'That isn’t in your Inbox any more.')
    return c.json({ read: true as const }, 200)
  })

  v1.openapi(suggestionRoute, async c => {
    const { read } = c.req.valid('json')
    const found = await markSuggestionFor(c.env, c.req.valid('param').id, read, c.get('userId')!)
    if (!found) return refuse(c, 'not_found', 'No such suggestion.')
    return c.json({ read }, 200)
  })
}

/**
 * The turned-away person's kept places, named for whoever answered. The
 * decline is already saved by now, so failing to name them is not a failed
 * answer: they are counted instead.
 */
async function keptNames(env: Env, deciderId: PersonId, kept: HeldSignup[]): Promise<string[]> {
  try {
    return await namedFor(env, deciderId, kept)
  } catch (error) {
    console.error('couldn’t name the places a turned-away person keeps', error)
    if (kept.length === 0) return []
    return [kept.length === 1 ? 'one campaign' : `${kept.length} campaigns`]
  }
}
