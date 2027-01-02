import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { and, eq, isNull, or } from 'drizzle-orm'
import { db, schema } from '../../db/index.ts'
import { isTimeZone } from '../../db/settings.ts'
import { body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { noteNoEmail, saidNoEmail } from '../../notify/email-choice.ts'
import { DM_ALWAYS, DM_AS_GM, DM_NEVER } from '../../notify/dm-choice.ts'
import { emailRemindersOf } from '../../notify/email-reminders.ts'
import { hearBy, hearingOf } from '../../notify/hearing.ts'
import { stopNotices } from '../../notify/push-devices.ts'

/**
 * Whether the bot may DM you about the tables you play at: a table's
 * reminder, date poll and recap, when its GM turned those on
 * (`src/attendance/player-dm.ts`). Yours to turn off on Account, whatever any
 * GM chose, or to ask for from every one. A survey sent to you still reaches you: it is only yours.
 */
const BotDms = z
  .object({
    botDms: z.boolean(),
    always: z.boolean().openapi({
      description:
        'Whether or not a campaign’s GM turned its DMs on, and when a session moves or is off too.'
    })
  })
  .openapi('BotDms')
const botDmsOf = (kept: number) => ({ botDms: kept !== DM_NEVER, always: kept === DM_ALWAYS })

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
  request: body(
    z
      .object({
        botDms: z.boolean(),
        always: z.boolean().optional(),
        answers: z.boolean().optional().openapi({
          description: 'This is how you want to hear about sessions, so nothing asks you again.'
        })
      })
      .strict()
  ),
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
  .object({
    emailReminders: z.boolean(),
    address: z.string().nullable(),
    answered: z.boolean().openapi({
      description: 'You have said whether you want them. Until then a campaign you join asks.'
    })
  })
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

/**
 * The two above as one question, for kith.town and the campaign pages of its game sites
 * (`src/api/doors.ts`): by email, by the bot's DMs, or only in the Inbox.
 */
const HEAR_BY = z.enum(['email', 'discord', 'here'])
const Hearing = z
  .object({
    by: HEAR_BY.nullable().openapi({
      description:
        'What you picked. Null until you have, for a mix of settings, or for notifications on your devices (`/me/devices`).'
    }),
    answered: z.boolean().openapi({
      description:
        'Nothing need ask you again. Email picked with no address yet still asks for one.'
    }),
    address: z.string().nullable(),
    discord: z.boolean().openapi({ description: 'You have a Discord the bot could DM.' })
  })
  .openapi('Hearing')

const getHearingRoute = createRoute({
  method: 'get',
  path: '/me/hearing',
  summary: 'How you hear about sessions',
  responses: { 200: json(Hearing, 'Your choice'), 401: refusal('Not signed in') }
})

const putHearingRoute = createRoute({
  method: 'put',
  path: '/me/hearing',
  middleware: [writeGuard] as const,
  summary: 'Say how you want to hear about sessions',
  request: body(
    z
      .object({
        by: HEAR_BY,
        timezone: z.string().max(80).optional().openapi({
          description: 'The zone your browser keeps, for the times in the emails.'
        })
      })
      .strict()
  ),
  responses: {
    200: json(Hearing, 'Your choice now'),
    400: refusal('Not one of the three'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    415: refusal('Not JSON')
  }
})

/**
 * The time zone somebody sees times in (Jrvs, 22 Dec: their local time, or the
 * one they choose). Null follows their browser, which only the browser knows:
 * `seen` is it saying so, kept for the times in reminder emails and notifications,
 * and for nobody who gets none.
 */
const Timezone = z.object({ timezone: z.string().nullable() }).openapi('Timezone')
const Zone = z.string().max(80).refine(isTimeZone, 'not a time zone Kith.town knows')

const putTimezoneRoute = createRoute({
  method: 'put',
  path: '/me/timezone',
  middleware: [writeGuard] as const,
  summary: 'Choose the time zone you see times in, or null for wherever you are',
  request: body(z.object({ timezone: Zone.nullable() }).strict()),
  responses: {
    200: json(Timezone, 'Your choice now'),
    400: refusal('Not a time zone Kith.town knows'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    415: refusal('Not JSON')
  }
})

const seenTimezoneRoute = createRoute({
  method: 'put',
  path: '/me/timezone/seen',
  middleware: [writeGuard] as const,
  summary: 'The zone your browser keeps, for the times in your reminders',
  description:
    'Kept only while Kith.town emails you reminders or notifies your devices, and you have chosen no zone.',
  request: body(z.object({ timezone: Zone }).strict()),
  responses: {
    200: json(z.object({ ok: z.literal(true) }), 'Kept, or not needed'),
    400: refusal('Not a time zone Kith.town knows'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    415: refusal('Not JSON')
  }
})

export function dmRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(putTimezoneRoute, async c => {
    const userId = c.get('userId')!
    const { timezone } = c.req.valid('json')
    const updated = await db(c.env)
      .update(schema.users)
      // The browser's is asked for again if it is ever needed.
      .set({ timezone, emailTimezone: null })
      .where(eq(schema.users.id, userId))
      .returning({ timezone: schema.users.timezone })
    if (updated.length === 0) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json({ timezone: updated[0]!.timezone }, 200)
  })

  v1.openapi(seenTimezoneRoute, async c => {
    const userId = c.get('userId')!
    await db(c.env)
      .update(schema.users)
      .set({ emailTimezone: c.req.valid('json').timezone })
      .where(
        and(
          eq(schema.users.id, userId),
          or(eq(schema.users.emailReminders, 1), eq(schema.users.pushNotices, 1)),
          isNull(schema.users.timezone)
        )
      )
    return c.json({ ok: true as const }, 200)
  })

  v1.openapi(getHearingRoute, async c => {
    const userId = c.get('userId')
    const hearing = userId && (await hearingOf(c.env, userId))
    if (!hearing) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json(hearing, 200)
  })

  v1.openapi(putHearingRoute, async c => {
    const { by, timezone } = c.req.valid('json')
    // A zone Kith doesn't know is no reason to lose their answer.
    const zone = timezone !== undefined && isTimeZone(timezone) ? timezone : undefined
    const hearing = await hearBy(c.env, c.get('userId')!, by, zone)
    if (!hearing) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json(hearing, 200)
  })

  v1.openapi(getEmailRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const choice = await emailRemindersOf(c.env, userId)
    if (!choice) return refuse(c, 'unauthenticated', 'Sign in first.')
    const answered = choice.on || (await saidNoEmail(c.env, userId))
    return c.json({ emailReminders: choice.on, address: choice.address, answered }, 200)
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
      .set(emailReminders ? { emailReminders: 1 } : { emailReminders: 0, emailTimezone: null })
      .where(eq(schema.users.id, userId))
    if (emailReminders) await stopNotices(c.env, userId)
    else await noteNoEmail(c.env, userId)
    return c.json({ emailReminders, address: before.address, answered: true }, 200)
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
    return c.json(botDmsOf(user.botDms), 200)
  })

  v1.openapi(putRoute, async c => {
    const userId = c.get('userId')!
    const { botDms, always = false, answers = always } = c.req.valid('json')
    const updated = await db(c.env)
      .update(schema.users)
      .set(
        botDms
          ? // Asked for again, DMs Discord once refused are worth another try.
            { botDms: always ? DM_ALWAYS : DM_AS_GM, dmState: 'unknown' }
          : { botDms: DM_NEVER }
      )
      .where(eq(schema.users.id, userId))
      .returning({ botDms: schema.users.botDms })
    if (updated.length === 0) return refuse(c, 'unauthenticated', 'Sign in first.')
    // Said how they want to hear: a campaign they join needn't ask.
    if (answers) await noteNoEmail(c.env, userId)
    if (botDms && always) await stopNotices(c.env, userId)
    return c.json(botDmsOf(updated[0]!.botDms), 200)
  })
}
