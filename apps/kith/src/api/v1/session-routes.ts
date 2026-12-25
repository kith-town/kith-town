import { circleOfCampaign } from '../../circles/index.ts'
import type { PersonId } from '../../people.ts'
import { wikiAsIs, wordsFor } from '../../hub/wiki-pages.ts'
import { withoutLinks } from '../../wiki-words.ts'
import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { and, eq } from 'drizzle-orm'
import { openPollFromConsole } from '../../console/polls.ts'
import { MAX_DATES } from '../../polls/parse-dates.ts'
import { sessionDetail } from '../../console/session-detail.ts'
import { db, schema } from '../../db/index.ts'
import type { Env } from '../../env.ts'
import { outKey } from '../../attendance/out-key.ts'
import { mayRecap } from '../../logs/recap.ts'
import { mayRestore } from '../../sessions/restore.ts'
import { cancelPlayed, cancelSession, lockSession } from '../../sessions/lifecycle.ts'
import { mayUnlock } from '../../sessions/unlock.ts'
import { Id, body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { SessionPlan } from './session-schema.ts'
import { campaignToRun } from './table-routes.ts'

/**
 * A session's own actions, for whoever runs its table: its GMs, and whoever
 * runs its circle. Open a date poll to move it, lock or unlock it, call it off, or say a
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
  summary: 'Lock a session you run: answers stop moving it, until it is unlocked',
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

const unlockRoute = createRoute({
  method: 'post',
  path: '/sessions/{id}/unlock',
  middleware: [writeGuard] as const,
  summary: 'Unlock a session you run, until it starts: it takes answers again, and they decide',
  request: { params: Id, ...body(z.object({}).strict()) },
  responses: {
    200: json(z.object({ outcome: z.enum(['unlocked', 'not-locked']) }), 'Unlocked'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a session you run'),
    409: refusal('It has started, or is off'),
    415: refusal('Not JSON')
  }
})

const playRoute = createRoute({
  method: 'post',
  path: '/sessions/{id}/play',
  middleware: [writeGuard] as const,
  summary: 'Play a session you run without whoever can’t make it: it’s on, and the table is told',
  request: { params: Id, ...body(z.object({ out: z.string() })) },
  responses: {
    200: json(z.object({ outcome: z.enum(['playing', 'nobody-out']) }), 'It’s on'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a session you run'),
    409: refusal('It is over, off or locked in'),
    415: refusal('Not JSON')
  }
})

const restoreRoute = createRoute({
  method: 'post',
  path: '/sessions/{id}/restore',
  middleware: [writeGuard] as const,
  summary: 'Put a session you run that was called off back on, with its place and its answers',
  request: { params: Id, ...body(z.object({}).strict()) },
  responses: {
    200: json(z.object({ outcome: z.enum(['restored', 'already']) }), 'Back on'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a session you run'),
    409: refusal('Its time has passed'),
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

export const BUSY =
  'A date poll is just being opened or settled for it. Give it a minute, then look again.'
export const NOT_YOURS = 'You don’t run this session, or it’s gone.'

/** The session's campaign, when this person may run it; a session with no campaign (a retired game day) is nobody's here. */
export async function sessionToRun(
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

async function planOf(env: Env, sessionId: string, viewer: PersonId) {
  const detail = await sessionDetail(env, sessionId)
  if (!detail) return undefined
  const open = detail.state !== 'PLAYED' && detail.state !== 'CANCELLED'
  const held = detail.quorum.vetoes.length > 0 && detail.state !== 'LOCKED'
  // Whoever was out is back in, and the date poll for it goes on: it can still be played as planned.
  const waiting = detail.quorum.rule === 'unanimous' && detail.state === 'JEOPARDY'
  const polls = await db(env)
    .select({ id: schema.datePolls.id })
    .from(schema.datePolls)
    .where(
      and(eq(schema.datePolls.targetSessionId, sessionId), eq(schema.datePolls.status, 'open'))
    )
    .all()
  // Whoever runs its circle may be a player here, or not in it at all: a link can name a hidden page.
  const id = detail.logs.length ? detail.campaignId : null
  const wiki = id
    ? await wikiAsIs(env, { id, circleId: await circleOfCampaign(env, id) }, viewer)
    : undefined
  const words = (text: string) => (wiki ? wordsFor(wiki, text) : withoutLinks(text))
  return SessionPlan.parse({
    ...detail,
    logs: detail.logs.map(log => {
      const mine = log.author === viewer
      return { ...log, body: mine ? log.body : words(log.body), mine, byPlayer: log.byPlayer === 1 }
    }),
    can: {
      poll: open && detail.state !== 'LOCKED' && polls.length === 0,
      lock: open && detail.state !== 'LOCKED' && !held,
      unlock: mayUnlock(detail),
      playWithout: open && (held || waiting),
      change: open && !detail.resting && detail.startsAt > Date.now() / 1000,
      note: open,
      cancel: open,
      restore: await mayRestore(env, sessionId),
      neverHappened: detail.state === 'PLAYED',
      recap:
        detail.state === 'PLAYED' &&
        (await mayRecap(env, detail.campaignId, sessionId, viewer)) === 'yes'
    },
    outKey: outKey(detail.quorum.vetoes),
    openPollIds: polls.map(p => p.id)
  })
}

export function sessionRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(sessionPlanRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const { id } = c.req.valid('param')
    if (!(await sessionToRun(c.env, id, userId))) return refuse(c, 'not_found', NOT_YOURS)
    const plan = await planOf(c.env, id, userId)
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

  v1.openapi(unlockRoute, async c => {
    const userId = c.get('userId')!
    const { id } = c.req.valid('param')
    if (!(await sessionToRun(c.env, id, userId))) return refuse(c, 'not_found', NOT_YOURS)
    const lock = c.env.SESSION_LOCK.get(c.env.SESSION_LOCK.idFromName(id))
    const outcome = await lock.unlock({ sessionId: id, actorId: userId })
    if (outcome === 'unlocked' || outcome === 'not-locked') return c.json({ outcome }, 200)
    if (outcome === 'too-late')
      return refuse(c, 'conflict', 'That session has started, or is already off.')
    return refuse(c, 'not_found', NOT_YOURS)
  })

  v1.openapi(playRoute, async c => {
    const userId = c.get('userId')!
    const { id } = c.req.valid('param')
    const { out } = c.req.valid('json')
    if (!(await sessionToRun(c.env, id, userId))) return refuse(c, 'not_found', NOT_YOURS)
    const lock = c.env.SESSION_LOCK.get(c.env.SESSION_LOCK.idFromName(id))
    const outcome = await lock.playWithout({ sessionId: id, actorId: userId, out })
    if (outcome === 'playing' || outcome === 'nobody-out') return c.json({ outcome }, 200)
    if (outcome === 'out-changed')
      return refuse(
        c,
        'conflict',
        'Somebody else is out, or back in, since you looked. Look again.'
      )
    if (outcome === 'counting')
      return refuse(c, 'conflict', 'It needs enough people to say yes, whoever is out.')
    if (outcome === 'moving') return refuse(c, 'conflict', BUSY)
    if (outcome === 'locked') return refuse(c, 'conflict', 'It’s locked in already, so it’s on.')
    if (outcome === 'too-late')
      return refuse(c, 'conflict', 'That session is over, or already off.')
    return refuse(c, 'not_found', NOT_YOURS)
  })

  v1.openapi(restoreRoute, async c => {
    const userId = c.get('userId')!
    const { id } = c.req.valid('param')
    if (!(await sessionToRun(c.env, id, userId))) return refuse(c, 'not_found', NOT_YOURS)
    const lock = c.env.SESSION_LOCK.get(c.env.SESSION_LOCK.idFromName(id))
    const outcome = await lock.restore({ sessionId: id, actorId: userId })
    if (outcome === 'restored' || outcome === 'already') return c.json({ outcome }, 200)
    if (outcome === 'moving') return refuse(c, 'conflict', BUSY)
    if (outcome === 'not-running')
      return refuse(c, 'conflict', 'Its campaign isn’t running, so its sessions can’t go back on.')
    if (outcome === 'number-taken')
      return refuse(
        c,
        'conflict',
        'Another session has its number now. Add one on that day instead, with a name of its own.'
      )
    if (outcome === 'clash')
      return refuse(
        c,
        'conflict',
        'Another session of this campaign is on at that time. Call that one off first, or add one on another day.'
      )
    if (outcome === 'too-late')
      return refuse(c, 'conflict', 'Its time has passed. Add a session on a new day instead.')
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
