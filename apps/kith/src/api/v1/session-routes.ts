import type { PersonId } from '../../people.ts'
import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { and, eq } from 'drizzle-orm'
import { openPollFromConsole } from '../../console/polls.ts'
import { MAX_DATES } from '../../polls/parse-dates.ts'
import { sessionDetail } from '../../console/session-detail.ts'
import { db, schema } from '../../db/index.ts'
import type { Env } from '../../env.ts'
import { cancelPlayed, cancelSession, lockSession } from '../../sessions/lifecycle.ts'
import { Id, body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { SessionPlan } from './schemas.ts'
import { campaignToRun } from './table-routes.ts'

/**
 * A session's own actions, for whoever runs its table: its GMs, and whoever
 * runs its circle. Open a date poll to move it, lock it, call it off, or say a
 * played one never happened. Each is the function the console and the bot
 * call; who may is `canAct` on its campaign, asked afresh, and a session that
 * isn't yours is not found.
 */
const sessionPlanRoute = createRoute({
  method: 'get',
  path: '/sessions/{id}/plan',
  summary:
    'A session you run: who has said what, its thread and event, its log, and what you can do with it',
  request: { params: Id },
  responses: {
    200: json(SessionPlan, 'The session'),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    404: refusal('Not a session you run')
  }
})

const pollRoute = createRoute({
  method: 'post',
  path: '/sessions/{id}/poll',
  middleware: [writeGuard] as const,
  summary: 'Open a date poll to move a session you run',
  request: {
    params: Id,
    ...body(
      z
        .object({
          dates: z.string().min(1).max(2000).optional().openapi({
            description: 'The days that might work, one per line, as the Discord modal takes them.'
          }),
          slots: z
            .array(z.object({ startsAt: z.number().int(), endsAt: z.number().int() }).strict())
            .min(1)
            .max(MAX_DATES)
            .optional()
            .openapi({
              description:
                'The days that might work, each with its start and closing time in Unix seconds. This or `dates`.'
            }),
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
    400: refusal('Days Kith.town couldn’t read'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a session you run'),
    409: refusal('A poll is open on it already, or it is over, off or locked in'),
    415: refusal('Not JSON'),
    500: refusal('Kith.town has nowhere to post it yet')
  }
})

const lockRoute = createRoute({
  method: 'post',
  path: '/sessions/{id}/lock',
  middleware: [writeGuard] as const,
  summary: 'Lock a session you run: answers stop moving it. Nothing unlocks',
  request: { params: Id, ...body(z.object({}).strict()) },
  responses: {
    200: json(z.object({ outcome: z.enum(['locked', 'already']) }), 'Locked'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a session you run'),
    409: refusal('It is over, or already off'),
    415: refusal('Not JSON')
  }
})

const cancelRoute = createRoute({
  method: 'post',
  path: '/sessions/{id}/cancel',
  middleware: [writeGuard] as const,
  summary: 'Call off a session you run, or say a played one never happened',
  request: {
    params: Id,
    ...body(
      z
        .object({
          played: z.boolean().optional().openapi({
            description:
              'True: it was marked played and never happened. No notice; its register is wiped.'
          })
        })
        .strict()
    )
  },
  responses: {
    200: json(z.object({ outcome: z.enum(['cancelled', 'already']) }), 'Off'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a session you run'),
    409: refusal('Played already, or (with played) not played'),
    415: refusal('Not JSON')
  }
})

const NOT_YOURS = 'Kith.town has no session here that you run.'

/** The session's campaign, when this person may run it; a session with no campaign (a retired game day) is nobody's here. */
async function sessionToRun(
  env: Env,
  sessionId: string,
  userId: PersonId | undefined
): Promise<string | undefined> {
  if (!userId) return undefined
  const row = await db(env)
    .select({ campaignId: schema.sessions.campaignId })
    .from(schema.sessions)
    .where(eq(schema.sessions.id, sessionId))
    .get()
  if (!row?.campaignId) return undefined
  return (await campaignToRun(env, row.campaignId, userId)) ? row.campaignId : undefined
}

async function planOf(env: Env, sessionId: string) {
  const detail = await sessionDetail(env, sessionId)
  if (!detail) return undefined
  const open = detail.state !== 'PLAYED' && detail.state !== 'CANCELLED'
  const polls = await db(env)
    .select({ id: schema.datePolls.id })
    .from(schema.datePolls)
    .where(
      and(eq(schema.datePolls.targetSessionId, sessionId), eq(schema.datePolls.status, 'open'))
    )
    .all()
  return SessionPlan.parse({
    ...detail,
    can: {
      poll: open && detail.state !== 'LOCKED' && polls.length === 0,
      lock: open && detail.state !== 'LOCKED',
      cancel: open,
      neverHappened: detail.state === 'PLAYED'
    },
    openPollIds: polls.map(p => p.id)
  })
}

export function sessionRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(sessionPlanRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const { id } = c.req.valid('param')
    if (!(await sessionToRun(c.env, id, userId))) return refuse(c, 'not_found', NOT_YOURS)
    const plan = await planOf(c.env, id)
    return plan ? c.json(plan, 200) : refuse(c, 'not_found', NOT_YOURS)
  })

  v1.openapi(pollRoute, async c => {
    const userId = c.get('userId')!
    const { id } = c.req.valid('param')
    if (!(await sessionToRun(c.env, id, userId))) return refuse(c, 'not_found', NOT_YOURS)
    // Only a session still to come can be moved: the plan's own rule.
    const { sessions } = schema
    const session = await db(c.env)
      .select({ state: sessions.state, startsAt: sessions.startsAt, endsAt: sessions.endsAt })
      .from(sessions)
      .where(eq(sessions.id, id))
      .get()
    if (!session) return refuse(c, 'not_found', NOT_YOURS)
    const { state } = session
    // Days typed as text keep the session's own length, as the Discord modal's do.
    const durationMinutes = Math.round((session.endsAt - session.startsAt) / 60)
    if (state === 'PLAYED' || state === 'CANCELLED' || state === 'LOCKED') {
      return refuse(
        c,
        'conflict',
        state === 'LOCKED'
          ? 'It’s locked in, so it can’t move.'
          : 'It has already happened or been called off.'
      )
    }
    const result = await openPollFromConsole(
      c.env,
      { durationMinutes, ...c.req.valid('json'), targetSessionId: id },
      userId
    )
    if (result.ok) return c.json({ id: result.pollId }, 201)
    if (result.status === 409) return refuse(c, 'conflict', result.error)
    if (result.status === 503) return refuse(c, 'internal', result.error)
    return refuse(c, 'invalid', result.error)
  })

  v1.openapi(lockRoute, async c => {
    const userId = c.get('userId')!
    const { id } = c.req.valid('param')
    if (!(await sessionToRun(c.env, id, userId))) return refuse(c, 'not_found', NOT_YOURS)
    const outcome = await lockSession(c.env, id, userId)
    if (outcome === 'locked' || outcome === 'already') return c.json({ outcome }, 200)
    if (outcome === 'too-late')
      return refuse(c, 'conflict', 'That session is over, or already off.')
    return refuse(c, 'not_found', NOT_YOURS)
  })

  v1.openapi(cancelRoute, async c => {
    const userId = c.get('userId')!
    const { id } = c.req.valid('param')
    if (!(await sessionToRun(c.env, id, userId))) return refuse(c, 'not_found', NOT_YOURS)
    if (c.req.valid('json').played === true) {
      const after = await cancelPlayed(c.env, id, userId)
      if (after === 'cancelled' || after === 'already') return c.json({ outcome: after }, 200)
      if (after === 'not-played') return refuse(c, 'conflict', 'That session hasn’t been played.')
      return refuse(c, 'not_found', NOT_YOURS)
    }
    // As a job: a second press answers 'already', so only a retry could tell the table.
    const outcome = await cancelSession(c.env, id, userId, { noticeLater: true })
    if (outcome === 'cancelled' || outcome === 'already') return c.json({ outcome }, 200)
    if (outcome === 'too-late')
      return refuse(c, 'conflict', 'That session has already been played.')
    return refuse(c, 'not_found', NOT_YOURS)
  })
}
