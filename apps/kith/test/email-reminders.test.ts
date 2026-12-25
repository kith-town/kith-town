import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Env } from '../src/env.ts'
import { db, schema } from '../src/db/index.ts'
import { ACCOUNT_ID } from '../src/people.ts'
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

/** A player at the table, by email (their account’s id) or by Discord. */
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
      dmState: ACCOUNT_ID.test(person) ? 'closed' : 'unknown',
      emailReminders: reminders ? 1 : 0
    })
  await db(env)
    .insert(schema.campaignMembers)
    .values({ campaignId: 'age-of-umbra', userId: person })
  if (address)
    await env.DB.prepare(
      'INSERT INTO sign_in_accounts (account_id, name, password_email, email_verified_at, created_at, updated_at) VALUES (?1, ?1, ?2, 1, 1, 1)'
    )
      .bind(person, address)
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
    await player('00000000-0000-4000-8000-0000000000a1', {
      reminders: true,
      address: 'bea@example.com'
    })
    await player('00000000-0000-4000-8000-0000000000a2', {
      reminders: false,
      address: 'cy@example.com'
    })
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

  it('say when in the zone each reader chose, or their browser keeps, or the campaign has', async () => {
    await player('00000000-0000-4000-8000-0000000000a1', {
      reminders: true,
      address: 'a@example.com'
    })
    await player('00000000-0000-4000-8000-0000000000a2', {
      reminders: true,
      address: 'b@example.com'
    })
    await player('00000000-0000-4000-8000-0000000000a3', {
      reminders: true,
      address: 'c@example.com'
    })
    const zone = (person: string, column: string, value: string) =>
      env.DB.prepare(`UPDATE users SET ${column} = ? WHERE discord_id = ?`)
        .bind(value, person)
        .run()
    await zone('00000000-0000-4000-8000-0000000000a1', 'timezone', 'Asia/Tokyo')
    await zone('00000000-0000-4000-8000-0000000000a1', 'email_timezone', 'America/Denver')
    await zone('00000000-0000-4000-8000-0000000000a2', 'email_timezone', 'America/Denver')
    await env.DB.prepare("UPDATE campaigns SET timezone = 'America/New_York'").run()

    await sendReminder(bindings(), await target(), 24)
    const text = (to: string) => emails.find(mail => mail.to === to)?.text
    expect(text('a@example.com')).toContain('Mon, Sep 21, 4:00 AM')
    expect(text('b@example.com')).toContain('Sun, Sep 20, 1:00 PM MDT')
    expect(text('c@example.com')).toContain('Sun, Sep 20, 3:00 PM EDT')
  })

  it('never send a rung twice, even one that errored, and skip a locked night or a test campaign', async () => {
    await player('00000000-0000-4000-8000-0000000000a1', {
      reminders: true,
      address: 'bea@example.com'
    })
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
    await player('00000000-0000-4000-8000-0000000000a1', {
      reminders: true,
      address: 'bea@example.com'
    })
    await db(env).insert(schema.attendance).values({
      sessionId: SESSION_ID,
      userId: '00000000-0000-4000-8000-0000000000a1',
      intent: 'in'
    })
    await sendReminder(bindings(), await target(), 24)
    expect(emails).toHaveLength(0)
  })
})

describe("a running campaign's day-of reminder", () => {
  it('is tomorrow for a reader whose day has not come yet', async () => {
    await player('00000000-0000-4000-8000-0000000000a1', {
      reminders: true,
      address: 'a@example.com'
    })
    await player('00000000-0000-4000-8000-0000000000a2', {
      reminders: true,
      address: 'b@example.com'
    })
    await env.DB.prepare(
      "UPDATE users SET timezone = 'Europe/Kyiv' WHERE discord_id = '00000000-0000-4000-8000-0000000000a1'"
    ).run()
    // Three hours later than it was seeded: 10:00 PM in London, past midnight in Kyiv.
    await env.DB.prepare('UPDATE sessions SET starts_at = starts_at + 10800').run()
    await emailDayOf(bindings(), await target(), new Date('2026-09-20T07:00:00Z'))
    const text = (to: string) => emails.find(mail => mail.to === to)?.text
    expect(text('a@example.com')).toContain('is tomorrow: Mon, Sep 21')
    expect(text('b@example.com')).toContain('is today: Sun, Sep 20')
  })

  it('emails whoever turned it on, through the day-of job, even with no Discord channel', async () => {
    await player('00000000-0000-4000-8000-0000000000a1', {
      reminders: true,
      address: 'bea@example.com'
    })
    await player('00000000-0000-4000-8000-0000000000a2', {
      reminders: true,
      address: 'cy@example.com'
    })
    await db(env).insert(schema.attendance).values({
      sessionId: SESSION_ID,
      userId: '00000000-0000-4000-8000-0000000000a2',
      intent: 'out'
    })
    const soon = Math.floor(Date.now() / 1000) + 3600
    // Midday for the reader, whenever this runs, so an hour from now is still today.
    const ahead = 12 - new Date().getUTCHours()
    await env.DB.prepare(
      "UPDATE users SET timezone = ? WHERE discord_id = '00000000-0000-4000-8000-0000000000a1'"
    )
      .bind(`Etc/GMT${ahead > 0 ? '-' : '+'}${Math.abs(ahead)}`) // the sign is the zone's, reversed
      .run()
    await env.DB.prepare(
      'UPDATE sessions SET starts_at = ?1, ends_at = ?1 + 14400, thread_id = NULL'
    )
      .bind(soon)
      .run()
    // On a clock where it isn't nearly midnight, or an hour from now is tomorrow.
    await env.DB.prepare('UPDATE campaigns SET discord_channel_id = NULL, timezone = ?')
      .bind(new Date().getUTCHours() < 12 ? 'UTC' : 'Etc/GMT+12')
      .run()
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

it('goes by the campaign’s clock, and still reaches everybody, when a zone cannot be read', async () => {
  await player('00000000-0000-4000-8000-00000000000a', {
    reminders: true,
    address: 'ana@example.com'
  })
  await player('00000000-0000-4000-8000-00000000000b', {
    reminders: true,
    address: 'bo@example.com'
  })
  const real = bindings()
  let failed = 0
  const DB = new Proxy(real.DB, {
    get(d1, key) {
      if (key !== 'prepare') return Reflect.get(d1, key).bind(d1)
      return (query: string) => {
        if (query.startsWith('select "timezone", "email_timezone"') && failed++ === 0)
          throw new Error('D1 is away')
        return d1.prepare(query)
      }
    }
  })
  expect(await emailDayOf({ ...real, DB }, await target())).toHaveLength(2)
  expect(failed).toBe(2)
  expect(emails).toHaveLength(2)
})

describe('the Inbox asks too', () => {
  it("shows a running campaign's session from its day-of reminder until it starts", async () => {
    await player('00000000-0000-4000-8000-0000000000a1', { reminders: false })
    const dayBefore = await inboxOf(
      bindings(),
      '00000000-0000-4000-8000-0000000000a1',
      new Date((STARTS_AT - 24 * 3600) * 1000)
    )
    expect(dayBefore.items.filter(item => item.kind === 'answer')).toEqual([])

    const now = new Date((STARTS_AT - 2 * 3600) * 1000)
    const inbox = await inboxOf(bindings(), '00000000-0000-4000-8000-0000000000a1', now)
    expect(inbox.items.filter(item => item.kind === 'answer')).toMatchObject([
      { id: `answer:${SESSION_ID}`, session: { id: SESSION_ID, startsAt: STARTS_AT }, intent: null }
    ])

    await db(env).insert(schema.attendance).values({
      sessionId: SESSION_ID,
      userId: '00000000-0000-4000-8000-0000000000a1',
      intent: 'out'
    })
    const answered = await inboxOf(bindings(), '00000000-0000-4000-8000-0000000000a1', now)
    expect(answered.items.filter(item => item.kind === 'answer')).toEqual([])
  })

  it('keeps it for a yes, to back out on the day', async () => {
    await player('00000000-0000-4000-8000-0000000000a1', { reminders: false })
    await db(env).insert(schema.attendance).values({
      sessionId: SESSION_ID,
      userId: '00000000-0000-4000-8000-0000000000a1',
      intent: 'in'
    })
    const inbox = await inboxOf(
      bindings(),
      '00000000-0000-4000-8000-0000000000a1',
      new Date((STARTS_AT - 3600) * 1000)
    )
    expect(inbox.items.filter(item => item.kind === 'answer')).toMatchObject([
      { intent: 'in', countedIn: true }
    ])
  })

  it('not while the evening is on hold', async () => {
    await player('00000000-0000-4000-8000-0000000000a1', {
      reminders: true,
      address: 'bea@example.com'
    })
    await env.DB.prepare("UPDATE sessions SET state = 'JEOPARDY'").run()
    const held = await inboxOf(
      bindings(),
      '00000000-0000-4000-8000-0000000000a1',
      new Date((STARTS_AT - 3600) * 1000)
    )
    expect(held.items.filter(item => item.kind === 'answer')).toEqual([])
    expect(await emailDayOf(bindings(), await target())).toEqual([])
    expect(emails).toHaveLength(0)
  })

  it('never on a locked night, nor for a test campaign', async () => {
    await player('00000000-0000-4000-8000-0000000000a1', { reminders: false })
    const at = new Date((STARTS_AT - 3600) * 1000)
    await env.DB.prepare('UPDATE campaigns SET staging = 1').run()
    const staged = await inboxOf(bindings(), '00000000-0000-4000-8000-0000000000a1', at)
    expect(staged.items.filter(item => item.kind === 'answer')).toEqual([])
    await env.DB.prepare('UPDATE campaigns SET staging = 0').run()
    await env.DB.prepare("UPDATE sessions SET state = 'LOCKED'").run()
    const locked = await inboxOf(bindings(), '00000000-0000-4000-8000-0000000000a1', at)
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
    expect(await before.json()).toEqual({
      emailReminders: false,
      address: 'bea@example.com',
      answered: false
    })
    const on = await call('/api/v1/me/email-reminders', cookie, { emailReminders: true })
    expect(await on.json()).toEqual({
      emailReminders: true,
      address: 'bea@example.com',
      answered: true
    })
  })

  it('asks once: keeping it on Kith.town is an answer too', async () => {
    await player('1001', { reminders: false })
    const cookie = await as('1001')
    const answered = async () =>
      ((await (await call('/api/v1/me/email-reminders', cookie)).json()) as { answered: boolean })
        .answered
    expect(await answered()).toBe(false)
    for (let i = 0; i < 2; i++)
      await call('/api/v1/me/email-reminders', cookie, { emailReminders: false })
    expect(await answered()).toBe(true)
    const kept = await env.DB.prepare(
      "SELECT count(*) AS n FROM audit_log WHERE action = 'person.no-email'"
    ).first()
    expect(kept).toEqual({ n: 1 })
  })

  it('will not turn on with nowhere to send them', async () => {
    await db(env)
      .insert(schema.users)
      .values({ ...bothIds('1001'), feedToken: 't-1001' })
    const cookie = await as('1001')
    const refused = await call('/api/v1/me/email-reminders', cookie, { emailReminders: true })
    expect(refused.status).toBe(409)
  })

  it('keeps the browser’s zone only while it sends them and none is chosen', async () => {
    await player('1001', { reminders: false })
    const cookie = await as('1001')
    const zones = () => env.DB.prepare('SELECT timezone, email_timezone AS seen FROM users').first()
    const seen = (timezone: string) => call('/api/v1/me/timezone/seen', cookie, { timezone })
    const choose = (timezone: string | null) => call('/api/v1/me/timezone', cookie, { timezone })
    const session = async () => (await call('/api/v1/session', cookie)).json()

    await seen('Asia/Tokyo')
    expect(await zones()).toEqual({ timezone: null, seen: null })
    expect(await session()).not.toHaveProperty('emailTimezone')
    await env.DB.prepare('UPDATE users SET email_reminders = 1').run()
    expect(await session()).toMatchObject({ timezone: null, emailTimezone: null })
    await seen('Asia/Tokyo')
    expect(await zones()).toEqual({ timezone: null, seen: 'Asia/Tokyo' })

    expect((await choose('Middle/Earth')).status).toBe(400)
    expect(await (await choose('America/New_York')).json()).toEqual({
      timezone: 'America/New_York'
    })
    await seen('Asia/Tokyo')
    expect(await zones()).toEqual({ timezone: 'America/New_York', seen: null })
    expect(await session()).toMatchObject({ timezone: 'America/New_York' })

    await choose(null)
    await seen('Asia/Tokyo')
    await call('/api/v1/me/email-reminders', cookie, { emailReminders: false })
    expect(await zones()).toEqual({ timezone: null, seen: null })
  })
})
