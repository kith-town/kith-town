import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { declineDate } from '../../campaigns/ready-to-date.ts'
import { answerAsk, askById, seePlace } from '../../campaigns/join-requests.ts'
import { writeOwnRecap } from '../../logs/own-recap.ts'
import { writeRecap } from '../../logs/recap.ts'
import { answerGone } from '../../sites/gone.ts'
import { loadProjectionTarget } from '../../projection/target.ts'
import { slotsRefused } from '../../console/polls.ts'
import { MAX_DATES } from '../../polls/parse-dates.ts'
import { decide } from '../../sessions/gm-call.ts'
import { daysToOffer } from '../../sessions/gm-days.ts'
import { siteDecisionWords } from '../../sessions/gm-words.ts'
import { answerWords } from '../../notify/join-news.ts'
import { Id, body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { inboxOf, markSuggestionFor } from './inbox.ts'
import { readSessionNews } from './inbox-news.ts'
import { readRecap } from '../../logs/unread-recap.ts'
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
        }),
        slots: z
          .array(z.object({ startsAt: z.number().int(), endsAt: z.number().int() }).strict())
          .min(1)
          .max(MAX_DATES)
          .optional()
          .openapi({
            description:
              'To find another date: the days to ask the table about, in Unix seconds. Without them, the next few evenings.'
          })
      })
    )
  },
  responses: {
    200: json(
      z.object({
        outcome: z.enum(['cancelled', 'moving', 'asking', 'playing']),
        message: z.string()
      }),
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

const daysRoute = createRoute({
  method: 'get',
  path: '/sessions/{id}/days',
  summary: 'The days to ask the table about, for an evening on hold you may move',
  request: { params: Id },
  responses: {
    200: json(
      z
        .object({
          suggested: z.array(z.object({ startsAt: z.number().int(), endsAt: z.number().int() })),
          minutes: z.number().int().openapi({ description: 'How long the session runs.' }),
          busy: z
            .array(
              z.object({
                name: z.string(),
                startsAt: z.number().int(),
                endsAt: z.number().int(),
                runs: z.boolean().openapi({ description: 'Whether you run it, or play in it.' })
              })
            )
            .openapi({ description: 'Your other sessions in the next 90 days.' })
        })
        .openapi('DaysToOffer'),
      'The next few evenings, and what else you have on'
    ),
    401: refusal('Not signed in'),
    404: refusal('Not a session you run'),
    409: refusal('Nothing to decide any more')
  }
})

const Answered = z.object({
  outcome: z.enum(['let-in', 'declined']),
  place: z.enum(['in', 'waitlisted']).nullable(),
  message: z.string()
})

const askRoute = createRoute({
  method: 'put',
  path: '/asks/{id}',
  middleware: [writeGuard] as const,
  summary: 'Let somebody who asked to join your campaign in, or say not this time',
  request: { params: Id, ...body(z.object({ answer: z.enum(['let-in', 'decline']) })) },
  responses: {
    200: json(Answered, 'Answered'),
    400: refusal('Not an answer'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Nobody waiting that you may answer'),
    409: refusal('Answered already, or its campaign is full or over'),
    415: refusal('Not JSON')
  }
})

const seenRoute = createRoute({
  method: 'post',
  path: '/asks/{id}/seen',
  middleware: [writeGuard] as const,
  summary: 'Got it: the answer to your ask to join leaves your Inbox',
  request: { params: Id },
  responses: {
    200: json(z.object({ seen: z.literal(true) }), 'Gone from your Inbox'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Nothing of yours'),
    415: refusal('Not JSON')
  }
})

const recapRoute = createRoute({
  method: 'post',
  path: '/sessions/{id}/recap',
  middleware: [writeGuard] as const,
  summary:
    'Write up a session you ran, which is posted in its thread, or one you played, once, for the campaign’s page alone',
  request: { params: Id, ...body(z.object({ body: z.string().max(4000) })) },
  responses: {
    201: json(z.object({ body: z.string() }), 'Written'),
    400: refusal('Nothing to write down'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a session you ran or played'),
    409: refusal('You wrote one of it already'),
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

const recapReadRoute = createRoute({
  method: 'post',
  path: '/recaps/{id}/read',
  middleware: [writeGuard] as const,
  summary: 'Say you have read a new recap, so it leaves your inbox',
  request: {
    params: z.object({ id: z.coerce.number().int().positive() }),
    ...body(z.object({}))
  },
  responses: {
    200: json(z.object({ read: z.literal(true) }), 'Read'),
    400: refusal('Not a recap'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('No such recap in your inbox'),
    415: refusal('Not JSON')
  }
})

const noDateRoute = createRoute({
  method: 'post',
  path: '/campaigns/{id}/no-date',
  middleware: [writeGuard] as const,
  summary: 'Not now: your Inbox stops offering to find a campaign you GM its first date',
  request: { params: Id },
  responses: {
    200: json(z.object({ ok: z.literal(true) }), 'Gone from your Inbox'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not waiting on you'),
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

  v1.openapi(noDateRoute, async c => {
    if (!(await declineDate(c.env, c.req.valid('param').id, c.get('userId')!)))
      return refuse(c, 'not_found', 'That isn’t in your Inbox any more.')
    return c.json({ ok: true as const }, 200)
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
    const { choice, startsAt, out, slots } = c.req.valid('json')
    const wrong = slots && slotsRefused(slots)
    if (wrong) return refuse(c, 'invalid', wrong)
    const result = await decide(c.env, {
      sessionId: id,
      choice,
      startsAt,
      out,
      days: slots?.map(slot => ({ ...slot, source: '' })),
      actorId: c.get('userId')!
    })
    const message = plain(siteDecisionWords(await loadProjectionTarget(c.env, id), result))
    const { outcome } = result
    if (
      outcome === 'cancelled' ||
      outcome === 'moving' ||
      outcome === 'asking' ||
      outcome === 'playing'
    )
      return c.json({ outcome, message }, 200)
    // Somebody else's session and no session answer the same, as on every read.
    if (result.outcome === 'not-gm' || result.outcome === 'gone')
      return refuse(c, 'not_found', 'This session isn’t yours to see, or it’s gone.')
    return refuse(c, 'conflict', message)
  })

  v1.openapi(daysRoute, async c => {
    const actorId = c.get('userId')
    if (!actorId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const { id } = c.req.valid('param')
    const target = await loadProjectionTarget(c.env, id)
    if (!target) return refuse(c, 'not_found', 'This session isn’t yours to see, or it’s gone.')
    const { startsAt } = target.session
    const result = await decide(c.env, {
      sessionId: id,
      choice: 'move',
      startsAt,
      days: 'ask',
      actorId
    })
    if (result.outcome === 'pick-days')
      return c.json(await daysToOffer(c.env, target, actorId, new Date()), 200)
    if (result.outcome === 'not-gm' || result.outcome === 'gone')
      return refuse(c, 'not_found', 'This session isn’t yours to see, or it’s gone.')
    return refuse(c, 'conflict', plain(siteDecisionWords(target, result)))
  })

  v1.openapi(askRoute, async c => {
    const { id } = c.req.valid('param')
    const facts = await askById(c.env, id)
    const result = await answerAsk(c.env, id, c.req.valid('json').answer, c.get('userId')!)
    const message = answerWords(result, facts?.person.name ?? 'Somebody')
    switch (result.outcome) {
      case 'let-in':
        return c.json({ outcome: result.outcome, place: result.place, message }, 200)
      case 'declined':
        return c.json({ outcome: result.outcome, place: null, message }, 200)
      // Somebody else's campaign and no ask answer the same, as on every read.
      case 'gone':
      case 'not-yours':
        return refuse(c, 'not_found', 'That request was already answered or withdrawn.')
      default:
        return refuse(c, 'conflict', message)
    }
  })

  v1.openapi(seenRoute, async c => {
    if (!(await seePlace(c.env, c.req.valid('param').id, c.get('userId')!)))
      return refuse(c, 'not_found', 'That was already dealt with, or it’s gone.')
    return c.json({ seen: true as const }, 200)
  })

  v1.openapi(recapRoute, async c => {
    const entry = {
      sessionId: c.req.valid('param').id,
      authorId: c.get('userId')!,
      body: c.req.valid('json').body
    }
    const asGm = await writeRecap(c.env, entry)
    const outcome = asGm.outcome === 'not-yours' ? await writeOwnRecap(c.env, entry) : asGm
    switch (outcome.outcome) {
      case 'written':
        return c.json({ body: outcome.body }, 201)
      case 'nothing-written':
        return refuse(c, 'invalid', 'Nothing to write down.')
      case 'already':
        return refuse(c, 'conflict', 'You’ve written a recap of this one. Change that one instead.')
      default:
        return refuse(c, 'not_found', 'This session isn’t yours to see, or it’s gone.')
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

  v1.openapi(recapReadRoute, async c => {
    if (!(await readRecap(c.env, c.get('userId')!, c.req.valid('param').id)))
      return refuse(c, 'not_found', 'That isn’t in your Inbox any more.')
    return c.json({ read: true as const }, 200)
  })

  v1.openapi(suggestionRoute, async c => {
    const { read } = c.req.valid('json')
    const found = await markSuggestionFor(c.env, c.req.valid('param').id, read, c.get('userId')!)
    if (!found) return refuse(c, 'not_found', 'That suggestion is already read, or it’s gone.')
    return c.json({ read }, 200)
  })
}
