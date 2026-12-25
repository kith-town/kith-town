import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { eq } from 'drizzle-orm'
import { db, schema } from '../../db/index.ts'
import type { ChangeOutcome } from '../../sessions/change.ts'
import { placeAsked, SNOWFLAKE } from './campaign-routes.ts'
import { Id, body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { noteSession, SESSION_NOTE_MAX } from '../../sessions/note.ts'
import { BUSY, NOT_YOURS, sessionToRun } from './session-routes.ts'

/** Another time or place for a session, or a note about it, by whoever runs it. Who may is `sessionToRun`'s rule. */
const changeRoute = createRoute({
  method: 'post',
  path: '/sessions/{id}/change',
  middleware: [writeGuard] as const,
  summary: 'Give a session you run another time or place, and tell the table',
  description:
    'With a new start, whoever was out is asked again and a date poll open on it closes. A new closing time or place alone keeps the answers.',
  request: {
    params: Id,
    ...body(
      z
        .object({
          seen: z
            .object({ startsAt: z.number().int(), endsAt: z.number().int() })
            .strict()
            .openapi({
              description: 'When it was as you last read it. Changed since, it is refused.'
            }),
          startsAt: z.number().int().openapi({ description: 'Unix seconds, within a year.' }),
          endsAt: z.number().int(),
          place: z
            .object({
              location: z.string().trim().max(100).optional(),
              voiceChannelId: SNOWFLAKE.optional().openapi({
                description: 'One of the campaign’s `places`; kith.town only. Not with `location`.'
              })
            })
            .strict()
            .optional()
            .openapi({
              description:
                'Left out, it stays where it is. Empty, it goes back to its campaign’s usual place.'
            })
        })
        .strict()
    )
  },
  responses: {
    200: json(z.object({ outcome: z.enum(['changed', 'same']) }), 'Changed'),
    400: refusal('Not a time to come within a year, or no such place'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a session you run'),
    409: refusal('It has started, is over, off or locked in, or another is on then'),
    415: refusal('Not JSON')
  }
})

const NOT_CHANGED = {
  over: ['conflict', 'It has already happened or been called off.'],
  started: ['conflict', 'It has started, so its time and place stay as they are.'],
  locked: [
    'conflict',
    'It’s locked in, so its day and start can’t change. Its closing time and place still can.'
  ],
  moving: ['conflict', BUSY],
  stale: [
    'conflict',
    'It has changed since you opened this. Check when it is now, then try again.'
  ],
  taken: ['conflict', 'Its campaign has another session at that time already.'],
  past: ['invalid', 'That time has already gone by.'],
  length: ['invalid', 'A session runs for a quarter of an hour to a day.'],
  resting: ['conflict', 'Its campaign is on a break. Bring it back first, so the table hears.'],
  'too-far': ['invalid', 'That’s more than a year away.'],
  'no-session': ['not_found', NOT_YOURS]
} as const satisfies Record<
  Exclude<ChangeOutcome, 'changed' | 'same'>,
  readonly ['conflict' | 'invalid' | 'not_found', string]
>

const noteRoute = createRoute({
  method: 'put',
  path: '/sessions/{id}/note',
  middleware: [writeGuard] as const,
  summary:
    'Write the party a note about a session you run: shown with it, and sent with its reminder',
  request: {
    params: Id,
    ...body(
      z
        .object({
          note: z.string().trim().max(SESSION_NOTE_MAX).openapi({
            description: 'One line. Empty takes it off.'
          })
        })
        .strict()
    )
  },
  responses: {
    200: json(z.object({ note: z.string().nullable() }), 'Saved'),
    400: refusal('Too long'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a session you run'),
    409: refusal('It has been played or called off'),
    415: refusal('Not JSON')
  }
})

export function sessionChangeRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(noteRoute, async c => {
    const userId = c.get('userId')!
    const { id } = c.req.valid('param')
    if (!(await sessionToRun(c.env, id, userId))) return refuse(c, 'not_found', NOT_YOURS)
    const saved = await noteSession(c.env, id, c.req.valid('json').note, userId)
    if (saved === 'no-session') return refuse(c, 'not_found', NOT_YOURS)
    if (saved === 'over') return refuse(c, 'conflict', NOT_CHANGED.over[1])
    return c.json(saved, 200)
  })

  v1.openapi(changeRoute, async c => {
    const userId = c.get('userId')!
    const { id } = c.req.valid('param')
    const campaignId = await sessionToRun(c.env, id, userId)
    const campaign =
      campaignId &&
      (await db(c.env)
        .select()
        .from(schema.campaigns)
        .where(eq(schema.campaigns.id, campaignId))
        .get())
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    const { seen, startsAt, endsAt, place } = c.req.valid('json')
    const at = place && (await placeAsked(c, campaign, userId, place))
    if (typeof at === 'string') return refuse(c, 'invalid', at)
    const lock = c.env.SESSION_LOCK.get(c.env.SESSION_LOCK.idFromName(id))
    const outcome = await lock.change({
      sessionId: id,
      actorId: userId,
      to: { seen, startsAt, endsAt, place: at }
    })
    if (outcome === 'changed' || outcome === 'same') return c.json({ outcome }, 200)
    const [code, message] = NOT_CHANGED[outcome]
    return refuse(c, code, message)
  })
}
