import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { MAX_AWAY } from '../../availability/fits.ts'
import { availabilityOf, partyAvailability, putAvailability } from '../../availability/kept.ts'
import { isTimeZone } from '../../db/settings.ts'
import { Id, body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { campaignToRun } from './table-routes.ts'
import { actorOf } from './writes.ts'

/**
 * When people can play (`src/availability/kept.ts`): your own, to say on Account, and your party's,
 * for whoever runs the campaign. On kith.town only (`src/api/doors.ts`).
 */
const Day = z
  .string()
  .regex(/^2\d{3}-\d{2}-\d{2}$/, 'Pick a day.')
  .refine(day => {
    const at = new Date(`${day}T00:00:00Z`)
    return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(day)
  }, 'That day doesn’t exist.')
const Weekdays = z
  .array(z.number().int().min(0).max(6))
  .max(7)
  .openapi({ description: 'Days of the week, 0 for Sunday. Empty: they haven’t said.' })
const Away = z.object({ from: Day, until: Day }).openapi({ description: 'Both days included.' })
const Own = z
  .object({
    days: Weekdays,
    away: z.array(Away),
    timezone: z
      .string()
      .nullable()
      .openapi({ description: 'The zone those are days in. Null where nothing is said.' })
  })
  .openapi('Availability')

const getRoute = createRoute({
  method: 'get',
  path: '/me/availability',
  summary: 'The days you can usually play, and the dates you are away',
  responses: { 200: json(Own, 'What you said'), 401: refusal('Not signed in') }
})

const putRoute = createRoute({
  method: 'put',
  path: '/me/availability',
  middleware: [writeGuard] as const,
  summary: 'Say which days you can usually play, or when you are away',
  description:
    'The GMs of campaigns you are in see it. It answers no session for you. Whichever you leave out stays as it was.',
  request: body(
    z
      .object({
        days: Weekdays.optional(),
        away: z
          .array(
            Away.refine(({ from, until }) => from <= until, 'The last day is before the first.')
          )
          .max(MAX_AWAY, `That’s more than ${MAX_AWAY} times away. Take one off first.`)
          .optional(),
        timezone: z.string().max(80).refine(isTimeZone, 'not a time zone Kith.town knows').openapi({
          description: 'The zone those are days in, unless you chose one on Account.'
        })
      })
      .strict()
  ),
  responses: {
    200: json(Own, 'What you said, now'),
    400: refusal('Not days'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    415: refusal('Not JSON')
  }
})

const partyRoute = createRoute({
  method: 'get',
  path: '/campaigns/{id}/availability',
  summary: 'When a campaign’s people can play, for whoever runs it',
  request: { params: Id },
  responses: {
    200: json(
      z
        .object({
          said: z.array(
            z.object({
              id: z.string(),
              name: z.string(),
              days: Weekdays,
              away: z.array(Away),
              timezone: z.string().openapi({ description: 'The zone those are days in.' })
            })
          ),
          quiet: z
            .array(z.string())
            .openapi({ description: 'Who hasn’t said, by name, but for you.' }),
          clashes: z.array(z.object({ sessionId: z.string(), away: z.array(z.string()) })).openapi({
            description: 'Its sessions to come that somebody is away for and hasn’t answered.'
          })
        })
        .openapi('PartyAvailability'),
      'What they said'
    ),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    404: refusal('Not a campaign you run')
  }
})

export function availabilityRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(getRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json(await availabilityOf(c.env, userId), 200)
  })

  v1.openapi(putRoute, async c => {
    const actor = await actorOf(c.env, c.get('userId')!)
    if (!actor) return refuse(c, 'unauthenticated', 'Sign in first.')
    const { timezone, ...change } = c.req.valid('json')
    await putAvailability(c.env, actor.person, change, timezone)
    return c.json(await availabilityOf(c.env, actor.person), 200)
  })

  v1.openapi(partyRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', 'You don’t run this campaign, or it’s gone.')
    return c.json(await partyAvailability(c.env, campaign.id, userId), 200)
  })
}
