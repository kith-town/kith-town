import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { addDevice, devicesOf, dropDevices } from '../../notify/push-devices.ts'
import { body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'

/**
 * Notifications about sessions on your phone or computer, in place of email or the bot's DMs
 * (`src/notify/push-devices.ts`). Each browser is added by itself, from kith.town alone: the
 * address is one its push service gave it there. Picking another way (`PUT /me/hearing`) ends them.
 */
const Devices = z
  .object({
    key: z.string().nullable().openapi({
      description: 'What a browser subscribes with. Null while notifications aren’t set up here.'
    }),
    on: z.boolean().openapi({ description: 'You asked for notifications.' }),
    devices: z.array(z.string()).openapi({
      description:
        'The browsers that get them, each by the SHA-256 of its push address, base64url. None while on: the last one is gone.'
    })
  })
  .openapi('Devices')

const Endpoint = z.string().max(1000)

const getRoute = createRoute({
  method: 'get',
  path: '/me/devices',
  summary: 'Whether your devices are notified about sessions',
  responses: { 200: json(Devices, 'Your choice'), 401: refusal('Not signed in') }
})

const putRoute = createRoute({
  method: 'put',
  path: '/me/devices',
  middleware: [writeGuard] as const,
  summary: 'Hear about sessions by notifications in this browser',
  request: body(
    z
      .object({ endpoint: Endpoint, p256dh: z.string().max(200), auth: z.string().max(100) })
      .strict()
  ),
  responses: {
    200: json(Devices, 'Your choice now'),
    400: refusal('Not a browser’s push subscription'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    409: refusal('Notifications aren’t set up'),
    415: refusal('Not JSON')
  }
})

const forgetRoute = createRoute({
  method: 'post',
  path: '/me/devices/forget',
  middleware: [writeGuard] as const,
  summary: 'Stop notifying this browser',
  request: body(z.object({ endpoint: Endpoint }).strict()),
  responses: {
    200: json(Devices, 'Your choice now'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    415: refusal('Not JSON')
  }
})

export function deviceRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(getRoute, async c => {
    const userId = c.get('userId')
    const devices = userId && (await devicesOf(c.env, userId))
    if (!devices) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json(devices, 200)
  })

  v1.openapi(putRoute, async c => {
    const userId = c.get('userId')!
    if (!c.env.PUSH_KEY)
      return refuse(c, 'conflict', 'Kith.town can’t send notifications right now.')
    if (!(await addDevice(c.env, userId, c.req.valid('json'))))
      return refuse(c, 'invalid', 'Kith.town can’t send notifications to this browser.')
    const devices = await devicesOf(c.env, userId)
    if (!devices) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json(devices, 200)
  })

  v1.openapi(forgetRoute, async c => {
    const userId = c.get('userId')!
    await dropDevices(c.env, userId, [c.req.valid('json').endpoint])
    const devices = await devicesOf(c.env, userId)
    if (!devices) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json(devices, 200)
  })
}
