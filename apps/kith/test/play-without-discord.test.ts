import { usersToWrite } from '../src/db/people-tables.ts'
import { env } from 'cloudflare:test'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { answerAsk } from '../src/campaigns/join-requests.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { resetSettings } from './reset-settings.ts'
import { seedRun, bothIds } from './rows.ts'
import { NO_SITES, as, testEnv, visitor } from './helpers.ts'

/**
 * Playing at a table without Discord: somebody who signed up by email follows
 * a table's invite, is seated (no server to join), answers for an evening and
 * finds their tables and Inbox on Kith.town. Discord is never asked about them.
 */
const app = createApp()
const SESSION_ID = 'age-of-umbra-s12'
const CAMPAIGN_ID = 'age-of-umbra'
const STARTS_AT = Math.floor(Date.now() / 1000) + 10 * 86_400

let discord: string[] = []

const bindings = () =>
  testEnv({ ...NO_SITES, CONSOLE_SESSION_SECRET: undefined, DISCORD_CLIENT_SECRET: undefined })

const call = visitor(bindings)

/** Signs Bea up by email and confirms her address: her cookie and her person. */
async function bea(): Promise<{ cookie: string; person: string }> {
  const made = await call('/auth/sign-up/', {
    method: 'POST',
    body: { name: 'Bea', email: 'bea@example.com', password: 'a long enough password' }
  })
  expect(made.status).toBe(200)
  const cookie = (made.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
  await env.DB.prepare('UPDATE sign_in_accounts SET email_verified_at = ?').bind(Date.now()).run()
  const session = (await (await call('/api/v1/session', { cookie })).json()) as {
    user: { id: string }
  }
  return { cookie, person: session.user.id }
}

beforeEach(async () => {
  discord = []
  // Every Discord call is recorded; none may name Bea.
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    discord.push(`${init?.method ?? 'GET'} ${url} ${String(init?.body ?? '')}`)
    return Response.json({ id: `msg-${discord.length}`, roles: [] })
  }) as typeof fetch

  for (const table of [
    'publications',
    'attendance',
    'audit_log',
    'jobs',
    'server_requests',
    'campaign_invites',
    'signups',
    'sessions',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_tokens',
    'sign_in_attempts',
    'sign_in_accounts',
    'users',
    'settings',
    'circle_settings'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  // A circle with a Discord server: a door Bea never needs to go through.
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await setSetting(env, SETTING_KEYS.timezone, 'America/New_York', FIRST_CIRCLE_ID)
  await seedRun(
    { name: 'Age of Umbra', discordChannelId: 'chan-1', discordRoleId: 'role-1' },
    { number: 12, startsAt: STARTS_AT, endsAt: STARTS_AT + 3 * 3600, location: 'The Wreck' }
  )
  await db(env)
    .insert(usersToWrite)
    .values({ ...bothIds('gm-1'), username: 'ugm', feedToken: 'tgm' })
  await db(env)
    .insert(schema.campaignMembers)
    .values({ campaignId: CAMPAIGN_ID, userId: 'gm-1', role: 'gm', joinedAt: 1 })
})

async function inviteCode(): Promise<string> {
  const gm = await as('gm-1')
  const res = await call(`/api/v1/campaigns/${CAMPAIGN_ID}/invite`, { cookie: gm })
  expect(res.status).toBe(200)
  return ((await res.json()) as { code: string }).code
}

describe('playing without Discord', () => {
  it('takes a seat at a running campaign in a circle with a server', async () => {
    const { cookie, person } = await bea()
    const code = await inviteCode()
    const joined = await call(`/api/v1/invites/${code}`, { method: 'POST', cookie, body: {} })
    expect(joined.status).toBe(200)
    const seat = await db(env)
      .select({ role: schema.campaignMembers.role })
      .from(schema.campaignMembers)
      .where(
        and(
          eq(schema.campaignMembers.campaignId, CAMPAIGN_ID),
          eq(schema.campaignMembers.userId, person)
        )
      )
      .get()
    expect(seat?.role).toBe('player')
    await drainJobs(bindings())
    expect(discord.filter(line => line.includes(person))).toEqual([])
  })

  it('answers for an evening, and finds it on their calendar and their Inbox', async () => {
    const { cookie, person } = await bea()
    const code = await inviteCode()
    await call(`/api/v1/invites/${code}`, { method: 'POST', cookie, body: {} })

    const rsvp = await call(`/api/v1/sessions/${SESSION_ID}/rsvp`, {
      method: 'PUT',
      cookie,
      body: { intent: 'in' }
    })
    expect(rsvp.status).toBe(200)
    const answer = await db(env)
      .select({ intent: schema.attendance.intent })
      .from(schema.attendance)
      .where(and(eq(schema.attendance.sessionId, SESSION_ID), eq(schema.attendance.userId, person)))
      .get()
    expect(answer?.intent).toBe('in')

    // The evening on their calendar, with their answer.
    const agenda = await call('/api/v1/me/agenda', { cookie })
    expect(agenda.status).toBe(200)
    const { rows } = (await agenda.json()) as {
      rows: { sessionId: string; myIntent: string | null; role: string | null }[]
    }
    expect(rows.find(row => row.sessionId === SESSION_ID)).toMatchObject({
      myIntent: 'in',
      role: 'player'
    })
    expect((await call('/api/v1/me/inbox', { cookie })).status).toBe(200)

    await drainJobs(bindings())
    expect(discord.filter(line => line.includes(person))).toEqual([])
  })

  it('asks to join a forming campaign, and is let in, with no server to be invited to', async () => {
    const { cookie, person } = await bea()
    await env.DB.prepare(
      `UPDATE campaigns SET state = 'FORMING', visibility = 'public' WHERE id = ?`
    )
      .bind(CAMPAIGN_ID)
      .run()
    const signup = await call(`/api/v1/campaigns/${CAMPAIGN_ID}/signup`, {
      method: 'PUT',
      cookie,
      body: { action: 'seat' }
    })
    expect(signup.status).toBe(200)
    expect(((await signup.json()) as { outcome: string }).outcome).toBe('asked')
    const ask = await db(env).select().from(schema.joinRequests).get()
    const { userId: gm } = (await db(env)
      .select({ userId: schema.campaignMembers.userId })
      .from(schema.campaignMembers)
      .where(eq(schema.campaignMembers.role, 'gm'))
      .get())!
    expect(await answerAsk(bindings(), ask!.id, 'let-in', gm)).toEqual({
      outcome: 'let-in',
      place: 'in'
    })
    await drainJobs(bindings())
    // Without a Discord there is no server to invite them to, and nothing is said of one.
    expect(await db(env).select().from(schema.serverRequests).all()).toEqual([])
    await drainJobs(bindings())
    expect(discord.filter(line => line.includes(person))).toEqual([])
  })
})
