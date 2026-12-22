import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Env } from '../src/env.ts'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { loadProjectionTarget } from '../src/projection/target.ts'
import { sendReminder } from '../src/attendance/reminders.ts'
import { emailDayOf } from '../src/notify/email-reminders.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { inboxOf } from '../src/api/v1/inbox.ts'
import { createApp } from '../src/http/app.ts'
import { resetSettings } from './reset-settings.ts'
import { seedRun, bothIds } from './rows.ts'
import { NO_SITES, as, testEnv } from './helpers.ts'
import { emailInto } from './outbox.ts'

/**
 * Email reminders and the Inbox's "Coming?" (Jrvs, 16 Dec: "Yes, off by
 * default, configurable in settings. An inbox for the site for those
 * notifications"): the attendance ladder by email, for whoever turned it on,
 * and in everybody's Inbox.
 */
const SESSION_ID = 'age-of-umbra-s12'
const STARTS_AT = Date.parse('2026-09-20T19:00:00Z') / 1000
const app = createApp()

let emails: { to: unknown; subject: string; text: string }[] = []

const bindings = () => testEnv({ ...NO_SITES, EMAIL: emailInto(() => emails) })

const target = async () => (await loadProjectionTarget(bindings(), SESSION_ID))!

/** A player at the table, by email (`account:<id>`) or by Discord. */
async function player(
  person: string,
  { reminders, address }: { reminders: boolean; address?: string }
) {
  await db(env)
    .insert(schema.users)
    .values({
      ...bothIds(person),
      globalName: person,
      feedToken: `t-${person}`,
      dmState: person.startsWith('account:') ? 'closed' : 'unknown',
      emailReminders: reminders ? 1 : 0
    })
  await db(env)
    .insert(schema.campaignMembers)
    .values({ campaignId: 'age-of-umbra', userId: person })
  if (address)
    await env.DB.prepare(
      'INSERT INTO sign_in_accounts (account_id, name, password_email, email_verified_at, created_at, updated_at) VALUES (?1, ?1, ?2, 1, 1, 1)'
    )
      .bind(person.replace('account:', ''), address)
      .run()
}

beforeEach(async () => {
  emails = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/users/@me/channels')) return Response.json({ id: 'dm-1' })
    return Response.json({ id: 'msg-1', channel_id: 'chan-1' })
  }) as typeof fetch
  for (const table of [
    'publications',
    'attendance',
    'campaign_members',
    'jobs',
    'sessions',
    'campaigns',
    'sign_in_sessions',
    'sign_in_tokens',
    'sign_in_accounts',
    'users',
    'settings',
    'circle_settings'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await seedRun(
    { name: 'Age of Umbra', kind: 'run', discordChannelId: 'chan-1', discordRoleId: 'role-1' },
    { number: 12, startsAt: STARTS_AT, endsAt: STARTS_AT + 4 * 3600, location: 'The Wreck' }
  )
  await env.DB.prepare("UPDATE sessions SET thread_id = 'thread-1'").run()
})

describe('email reminders', () => {
  it('go only to whoever turned them on, once a rung', async () => {
    await player('account:a1', { reminders: true, address: 'bea@example.com' })
    await player('account:a2', { reminders: false, address: 'cy@example.com' })
    // On, but nowhere to send them: Discord only.
    await player('1001', { reminders: true })

    await sendReminder(bindings(), await target(), 24)
    expect(emails.map(mail => mail.to)).toEqual(['bea@example.com'])
    expect(emails[0]?.subject).toContain('tomorrow')
    expect(emails[0]?.text).toContain('https://kith.town/agenda')
    expect(emails[0]?.text).toContain('https://kith.town/account')

    // A retried run sends none again; the next rung sends its own.
    await sendReminder(bindings(), await target(), 24)
    expect(emails).toHaveLength(1)
    await sendReminder(bindings(), await target(), 2)
    expect(emails).toHaveLength(2)
  })

  it('never send a rung twice, even one that errored, and skip a locked night or a test campaign', async () => {
    await player('account:a1', { reminders: true, address: 'bea@example.com' })
    const refusing = {
      ...bindings(),
      EMAIL: {
        send: async () => {
          throw new Error('mail is down')
        }
      } as unknown as SendEmail
    } as Env
    await sendReminder(refusing, await target(), 24)
    await sendReminder(bindings(), await target(), 24)
    expect(emails).toHaveLength(0)
    await sendReminder(bindings(), await target(), 72)
    expect(emails).toHaveLength(1)

    await env.DB.prepare('UPDATE campaigns SET staging = 1').run()
    await sendReminder(bindings(), await target(), 2)
    expect(emails).toHaveLength(1)
    await env.DB.prepare('UPDATE campaigns SET staging = 0').run()
    await env.DB.prepare("UPDATE sessions SET state = 'LOCKED'").run()
    await sendReminder(bindings(), await target(), 2)
    expect(emails).toHaveLength(1)
  })

  it('stop once they answer', async () => {
    await player('account:a1', { reminders: true, address: 'bea@example.com' })
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: SESSION_ID, userId: 'account:a1', intent: 'in' })
    await sendReminder(bindings(), await target(), 24)
    expect(emails).toHaveLength(0)
  })
})

describe("a running campaign's day-of reminder", () => {
  it('emails whoever turned it on, through the day-of job, even with no Discord channel', async () => {
    await player('account:a1', { reminders: true, address: 'bea@example.com' })
    await player('account:a2', { reminders: true, address: 'cy@example.com' })
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: SESSION_ID, userId: 'account:a2', intent: 'out' })
    const soon = Math.floor(Date.now() / 1000) + 3600
    await env.DB.prepare(
      'UPDATE sessions SET starts_at = ?1, ends_at = ?1 + 14400, thread_id = NULL'
    )
      .bind(soon)
      .run()
    await env.DB.prepare('UPDATE campaigns SET discord_channel_id = NULL').run()
    await env.DB.prepare('DELETE FROM jobs').run()
    await env.DB.prepare(
      "INSERT INTO jobs (id, kind, payload, run_at, idempotency_key) VALUES ('d1', 'session.day-of', ?, ?, 'd1')"
    )
      .bind(JSON.stringify({ sessionId: SESSION_ID }), soon - 7200)
      .run()

    await drainJobs(bindings())
    // Not to somebody who said they can't make it.
    expect(emails.map(mail => mail.to)).toEqual(['bea@example.com'])
    expect(emails[0]?.subject).toContain('is today')
    expect(await emailDayOf(bindings(), await target())).toEqual([])
  })
})

describe('the Inbox asks too', () => {
  it("shows a running campaign's session from its day-of reminder until it starts", async () => {
    await player('account:a1', { reminders: false })
    const dayBefore = await inboxOf(
      bindings(),
      'account:a1',
      new Date((STARTS_AT - 24 * 3600) * 1000)
    )
    expect(dayBefore.items.filter(item => item.kind === 'answer')).toEqual([])

    const now = new Date((STARTS_AT - 2 * 3600) * 1000)
    const inbox = await inboxOf(bindings(), 'account:a1', now)
    expect(inbox.items.filter(item => item.kind === 'answer')).toMatchObject([
      { id: `answer:${SESSION_ID}`, session: { id: SESSION_ID, startsAt: STARTS_AT }, intent: null }
    ])

    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: SESSION_ID, userId: 'account:a1', intent: 'out' })
    const answered = await inboxOf(bindings(), 'account:a1', now)
    expect(answered.items.filter(item => item.kind === 'answer')).toEqual([])
  })

  it('keeps it for a yes, to back out on the day', async () => {
    await player('account:a1', { reminders: false })
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: SESSION_ID, userId: 'account:a1', intent: 'in' })
    const inbox = await inboxOf(bindings(), 'account:a1', new Date((STARTS_AT - 3600) * 1000))
    expect(inbox.items.filter(item => item.kind === 'answer')).toMatchObject([
      { intent: 'in', countedIn: true }
    ])
  })

  it('not while the evening is on hold', async () => {
    await player('account:a1', { reminders: true, address: 'bea@example.com' })
    await env.DB.prepare("UPDATE sessions SET state = 'JEOPARDY'").run()
    const held = await inboxOf(bindings(), 'account:a1', new Date((STARTS_AT - 3600) * 1000))
    expect(held.items.filter(item => item.kind === 'answer')).toEqual([])
    expect(await emailDayOf(bindings(), await target())).toEqual([])
    expect(emails).toHaveLength(0)
  })

  it('never on a locked night, nor for a test campaign', async () => {
    await player('account:a1', { reminders: false })
    const at = new Date((STARTS_AT - 3600) * 1000)
    await env.DB.prepare('UPDATE campaigns SET staging = 1').run()
    const staged = await inboxOf(bindings(), 'account:a1', at)
    expect(staged.items.filter(item => item.kind === 'answer')).toEqual([])
    await env.DB.prepare('UPDATE campaigns SET staging = 0').run()
    await env.DB.prepare("UPDATE sessions SET state = 'LOCKED'").run()
    const locked = await inboxOf(bindings(), 'account:a1', at)
    expect(locked.items.filter(item => item.kind === 'answer')).toEqual([])
  })
})

describe('the setting', () => {
  const call = (path: string, cookie: string, body?: unknown) =>
    app.fetch(
      new Request(`https://kith.test${path}`, {
        method: body === undefined ? 'GET' : 'PUT',
        headers: {
          origin: 'https://kith.test',
          cookie,
          ...(body === undefined ? {} : { 'content-type': 'application/json' })
        },
        body: body === undefined ? null : JSON.stringify(body)
      }),
      bindings()
    )

  it('is off by default, and turns on where there is an address', async () => {
    const made = await app.fetch(
      new Request('https://kith.test/auth/sign-up/', {
        method: 'POST',
        headers: { origin: 'https://kith.test', 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Bea',
          email: 'bea@example.com',
          password: 'a long enough password'
        })
      }),
      bindings()
    )
    const cookie = (made.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    await env.DB.prepare('UPDATE sign_in_accounts SET email_verified_at = ?').bind(Date.now()).run()

    const before = await call('/api/v1/me/email-reminders', cookie)
    expect(await before.json()).toEqual({ emailReminders: false, address: 'bea@example.com' })
    const on = await call('/api/v1/me/email-reminders', cookie, { emailReminders: true })
    expect(await on.json()).toEqual({ emailReminders: true, address: 'bea@example.com' })
  })

  it('will not turn on with nowhere to send them', async () => {
    await db(env)
      .insert(schema.users)
      .values({ ...bothIds('1001'), feedToken: 't-1001' })
    const cookie = await as('1001')
    const refused = await call('/api/v1/me/email-reminders', cookie, { emailReminders: true })
    expect(refused.status).toBe(409)
  })
})
