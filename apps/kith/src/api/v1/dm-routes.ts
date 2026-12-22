import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { eq, sql } from 'drizzle-orm'
import { db, schema } from '../../db/index.ts'
import { body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { emailRemindersOf } from '../../notify/email-reminders.ts'

/**
 * Whether the bot may DM you about the tables you play at: a table's
 * reminder, date poll and recap, when its GM turned those on
 * (`src/attendance/player-dm.ts`). Yours to turn off on Account, whatever any
 * GM chose. A survey sent to you still reaches you: it is only yours.
 */
const BotDms = z.object({ botDms: z.boolean() }).openapi('BotDms')

const getRoute = createRoute({
  method: 'get',
  path: '/me/dms',
  summary: 'Whether the bot may DM you about the campaigns you play in',
  responses: { 200: json(BotDms, 'Your choice'), 401: refusal('Not signed in') }
})

const putRoute = createRoute({
  method: 'put',
  path: '/me/dms',
  middleware: [writeGuard] as const,
  summary: 'Let the bot DM you about the campaigns you play in, or not',
  request: body(BotDms.strict()),
  responses: {
    200: json(BotDms, 'Your choice now'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    415: refusal('Not JSON')
  }
})

/**
 * Whether Kith emails you a table's attendance reminders (off unless you turn
 * it on), and the address they would go to: the one you sign in with. Null
 * when you have none Kith can use (Discord only, or not confirmed yet).
 */
const EmailReminders = z
  .object({ emailReminders: z.boolean(), address: z.string().nullable() })
  .openapi('EmailReminders')

const getEmailRoute = createRoute({
  method: 'get',
  path: '/me/email-reminders',
  summary: 'Whether Kith emails you attendance reminders, and where',
  responses: { 200: json(EmailReminders, 'Your choice'), 401: refusal('Not signed in') }
})

const putEmailRoute = createRoute({
  method: 'put',
  path: '/me/email-reminders',
  middleware: [writeGuard] as const,
  summary: 'Turn email reminders on or off',
  request: body(z.object({ emailReminders: z.boolean() }).strict()),
  responses: {
    200: json(EmailReminders, 'Your choice now'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    409: refusal('No address to send them to'),
    415: refusal('Not JSON')
  }
})

export function dmRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(getEmailRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const choice = await emailRemindersOf(c.env, userId)
    if (!choice) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json({ emailReminders: choice.on, address: choice.address }, 200)
  })

  v1.openapi(putEmailRoute, async c => {
    const userId = c.get('userId')!
    const { emailReminders } = c.req.valid('json')
    const before = await emailRemindersOf(c.env, userId)
    if (!before) return refuse(c, 'unauthenticated', 'Sign in first.')
    if (emailReminders && !before.address)
      return refuse(
        c,
        'conflict',
        'Kith.town has no email address of yours to send them to: sign in with email or Google.'
      )
    await db(c.env)
      .update(schema.users)
      .set({ emailReminders: emailReminders ? 1 : 0, updatedAt: sql`(unixepoch())` })
      .where(eq(schema.users.id, userId))
    return c.json({ emailReminders, address: before.address }, 200)
  })

  v1.openapi(getRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const user = await db(c.env)
      .select({ botDms: schema.users.botDms })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .get()
    if (!user) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json({ botDms: user.botDms === 1 }, 200)
  })

  v1.openapi(putRoute, async c => {
    const userId = c.get('userId')!
    const { botDms } = c.req.valid('json')
    const updated = await db(c.env)
      .update(schema.users)
      .set({ botDms: botDms ? 1 : 0, updatedAt: sql`(unixepoch())` })
      .where(eq(schema.users.id, userId))
      .returning({ botDms: schema.users.botDms })
    if (updated.length === 0) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json({ botDms: updated[0]!.botDms === 1 }, 200)
  })
}
