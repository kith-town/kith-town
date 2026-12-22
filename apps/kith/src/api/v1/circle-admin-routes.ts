import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { HOME_CIRCLE } from '../../circles/index.ts'
import { auditLine, auditPage } from '../../console/audit.ts'
import { InvalidSetting, putSetting, settingsView } from '../../console/settings.ts'
import { SETTING_DEFAULTS, SETTING_KEYS, settingOr } from '../../db/settings.ts'
import type { Env } from '../../env.ts'
import { doorRows } from '../../hub/server-door.ts'
import { funnelView } from '../../obs/funnel.ts'
import { viewsByPage } from '../../obs/views.ts'
import { Id, body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { CircleChange, CircleSetting, DoorEntry, SignupFunnel } from './schemas.ts'
import { circleToRun } from './circle-routes.ts'

/**
 * A circle's own administration, on its Circle page: its settings, what has
 * changed in it, and its sign-ups (the funnel and the door). The console's
 * functions, told which circle; who may is `canAct` on it, asked afresh.
 *
 * The door is each circle's own: who has asked into its server. The funnel is
 * still the first circle's, since what it counts names no circle yet; another
 * circle is told so rather than shown the first circle's. An answer at the door
 * is `PUT /door/{id}`, the inbox's, so there is one set of rules for it.
 */
const Settings = z.object({ settings: z.array(CircleSetting) })
const Door = z.object({ asOf: z.number().int(), rows: z.array(DoorEntry) })
const SettingParams = z.object({ id: z.string().min(1).max(80), key: z.string().min(1).max(80) })

const settingsRoute = createRoute({
  method: 'get',
  path: '/circles/{id}/settings',
  summary: 'A circle’s settings: each with its value, its default and what changing it costs',
  request: { params: Id },
  responses: {
    200: json(Settings, 'Its settings'),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    404: refusal('Not a circle you run')
  }
})

const putSettingRoute = createRoute({
  method: 'put',
  path: '/circles/{id}/settings/{key}',
  middleware: [writeGuard] as const,
  summary: 'Change one of a circle’s settings, in its audit log under your name',
  request: {
    params: SettingParams,
    ...body(
      z
        .object({
          value: z.unknown(),
          onlyIfUnset: z
            .boolean()
            .optional()
            .openapi({ description: 'Leave a value somebody already chose as it is.' })
        })
        .strict()
    )
  },
  responses: {
    200: json(Settings, 'Its settings now'),
    400: refusal('Not a setting Kith.town reads, a read-only one, or not a value it can take'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a circle you run'),
    415: refusal('Not JSON')
  }
})

const changesRoute = createRoute({
  method: 'get',
  path: '/circles/{id}/changes',
  summary: 'What has changed in a circle, and who changed it, newest first',
  request: {
    params: Id,
    query: z.object({
      cursor: z.string().max(120).optional().openapi({ description: 'The last page’s cursor.' }),
      limit: z.coerce.number().int().min(1).max(200).optional()
    })
  },
  responses: {
    200: json(
      z.object({ rows: z.array(CircleChange), cursor: z.string().nullable() }),
      'A page of its changes'
    ),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    404: refusal('Not a circle you run')
  }
})

const signupsRoute = createRoute({
  method: 'get',
  path: '/circles/{id}/signups',
  summary: 'Where people get stuck on the way into a circle, over the last 30 days',
  request: { params: Id },
  responses: {
    200: json(SignupFunnel, 'Its funnel'),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    404: refusal('Not a circle you run, or one with no funnel yet')
  }
})

const doorRoute = createRoute({
  method: 'get',
  path: '/circles/{id}/door',
  summary: 'Who has asked into a circle’s server and isn’t in it yet',
  request: { params: Id },
  responses: {
    200: json(Door, 'Its door'),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    404: refusal('Not a circle you run')
  }
})

const NOT_YOURS = 'Kith.town has no circle here that you run.'
const NO_FUNNEL = 'This circle’s sign-ups aren’t counted apart yet, so it has no funnel of its own.'

const now = () => Math.floor(Date.now() / 1000)

async function settingsOf(env: Env, circleId: string) {
  return Settings.parse({ settings: await settingsView(env, circleId) })
}

export function circleAdminRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(settingsRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const circleId = await circleToRun(c.env, c.req.valid('param').id, userId)
    if (!circleId) return refuse(c, 'not_found', NOT_YOURS)
    return c.json(await settingsOf(c.env, circleId), 200)
  })

  v1.openapi(putSettingRoute, async c => {
    const userId = c.get('userId')!
    const { id, key } = c.req.valid('param')
    const circleId = await circleToRun(c.env, id, userId)
    if (!circleId) return refuse(c, 'not_found', NOT_YOURS)
    try {
      const { value, onlyIfUnset } = c.req.valid('json')
      await putSetting(c.env, key, value, userId, circleId, { onlyIfUnset })
    } catch (error) {
      if (error instanceof InvalidSetting) return refuse(c, 'invalid', error.message)
      throw error
    }
    return c.json(await settingsOf(c.env, circleId), 200)
  })

  v1.openapi(changesRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const circleId = await circleToRun(c.env, c.req.valid('param').id, userId)
    if (!circleId) return refuse(c, 'not_found', NOT_YOURS)
    const { cursor, limit } = c.req.valid('query')
    const page = await auditPage(c.env, { circleId, cursor, ...(limit ? { limit } : {}) })
    const zone = await settingOr<string>(
      c.env,
      SETTING_KEYS.timezone,
      SETTING_DEFAULTS.timezone,
      circleId
    )
    return c.json(
      { rows: page.rows.map(row => ({ ...row, line: auditLine(row, zone) })), cursor: page.cursor },
      200
    )
  })

  v1.openapi(signupsRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const circleId = await circleToRun(c.env, c.req.valid('param').id, userId)
    if (!circleId) return refuse(c, 'not_found', NOT_YOURS)
    if (circleId !== HOME_CIRCLE) return refuse(c, 'not_found', NO_FUNNEL)
    return c.json(
      SignupFunnel.parse({ ...(await funnelView(c.env)), pages: await viewsByPage(c.env) }),
      200
    )
  })

  v1.openapi(doorRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const circleId = await circleToRun(c.env, c.req.valid('param').id, userId)
    if (!circleId) return refuse(c, 'not_found', NOT_YOURS)
    return c.json({ asOf: now(), rows: await doorRows(c.env, circleId) }, 200)
  })
}
