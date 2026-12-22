import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { materialiseHorizon } from '../src/campaigns/materialise.ts'
import { NO_SITES, testEnv, visitor } from './helpers.ts'

/**
 * Running a table without Discord (Jrvs, 16 Dec: "GMs without Discord can run
 * tables"): somebody who signed up by email starts a circle of their own, makes
 * a table in it, starts it on a schedule, and the evenings come, with no
 * Discord server, no bot and no Discord call naming them.
 */
const app = createApp()
let discord: string[] = []

const bindings = () =>
  testEnv({ ...NO_SITES, CONSOLE_SESSION_SECRET: undefined, DISCORD_CLIENT_SECRET: undefined })

const call = visitor(bindings)

async function signUp(name: string, email: string): Promise<{ cookie: string; person: string }> {
  const made = await call('/auth/sign-up/', {
    method: 'POST',
    body: { name, email, password: 'a long enough password' }
  })
  expect(made.status).toBe(200)
  const cookie = (made.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
  await env.DB.prepare('UPDATE sign_in_accounts SET email_verified_at = ? WHERE password_email = ?')
    .bind(Date.now(), email)
    .run()
  const session = (await (await call('/api/v1/session', { cookie })).json()) as {
    user: { id: string }
  }
  return { cookie, person: session.user.id }
}

beforeEach(async () => {
  discord = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    discord.push(`${init?.method ?? 'GET'} ${url} ${String(init?.body ?? '')}`)
    return Response.json({ id: `msg-${discord.length}` })
  }) as typeof fetch
  for (const table of [
    'publications',
    'attendance',
    'audit_log',
    'jobs',
    'campaign_invites',
    'signups',
    'sessions',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_tokens',
    'sign_in_attempts',
    'sign_in_accounts'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await env.DB.prepare("DELETE FROM users WHERE discord_id LIKE 'account:%'").run()
})

describe('a GM without Discord', () => {
  it('starts a circle, makes a campaign, seats a player and runs it on a schedule', async () => {
    const gm = await signUp('Gale', 'gale@example.com')

    const circle = await call('/api/v1/circles', {
      method: 'POST',
      cookie: gm.cookie,
      body: { name: 'Thursday Folk' }
    })
    expect(circle.status).toBe(201)
    const circleId = ((await circle.json()) as { id: string }).id

    const table = await call(`/api/v1/circles/${circleId}/campaigns`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { name: 'Lanterns' }
    })
    expect(table.status).toBe(201)
    const tableId = ((await table.json()) as { id: string }).id

    const invite = await call(`/api/v1/campaigns/${tableId}/invite`, { cookie: gm.cookie })
    expect(invite.status).toBe(200)
    const { code } = (await invite.json()) as { code: string }
    const player = await signUp('Pip', 'pip@example.com')
    const joined = await call(`/api/v1/invites/${code}`, {
      method: 'POST',
      cookie: player.cookie,
      body: {}
    })
    expect(joined.status).toBe(200)

    const weekFromNow = Math.floor(Date.now() / 1000) + 7 * 86_400
    const scheduled = await call(`/api/v1/campaigns/${tableId}`, {
      method: 'PATCH',
      cookie: gm.cookie,
      body: { recurrenceAnchor: weekFromNow, intervalWeeks: 1 }
    })
    expect(scheduled.status).toBe(200)
    const started = await call(`/api/v1/campaigns/${tableId}/transition`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { to: 'RUNNING' }
    })
    expect(started.status).toBe(200)
    // The hourly cron makes the evenings; its jobs follow.
    await materialiseHorizon(bindings(), new Date())
    await drainJobs(bindings())

    const evenings = await db(env)
      .select({ id: schema.sessions.id })
      .from(schema.sessions)
      .where(eq(schema.sessions.campaignId, tableId))
      .all()
    expect(evenings.length).toBeGreaterThan(0)

    // The table is theirs to run, and on the player's calendar.
    const tables = await call('/api/v1/me/tables', { cookie: gm.cookie })
    expect(JSON.stringify(await tables.json())).toContain(tableId)
    const agenda = (await (await call('/api/v1/me/agenda', { cookie: player.cookie })).json()) as {
      rows: { campaignId: string | null; role: string | null }[]
    }
    expect(agenda.rows.filter(row => row.campaignId === tableId).length).toBe(evenings.length)
    // Discord never heard of either of them, or of the table.
    expect(discord).toEqual([])
  })

  it('decides an evening put on hold in their Inbox, and calls it off', async () => {
    const gm = await signUp('Gale', 'gale@example.com')
    const circleId = (
      (await (
        await call('/api/v1/circles', { method: 'POST', cookie: gm.cookie, body: { name: 'Folk' } })
      ).json()) as { id: string }
    ).id
    const tableId = (
      (await (
        await call(`/api/v1/circles/${circleId}/campaigns`, {
          method: 'POST',
          cookie: gm.cookie,
          body: { name: 'Embers' }
        })
      ).json()) as { id: string }
    ).id
    // Gale sits at it as its GM, as a roster can seat them.
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: tableId, userId: gm.person, role: 'gm', joinedAt: 1 })
    const { code } = (await (
      await call(`/api/v1/campaigns/${tableId}/invite`, { cookie: gm.cookie })
    ).json()) as { code: string }
    const player = await signUp('Pip', 'pip@example.com')
    await call(`/api/v1/invites/${code}`, { method: 'POST', cookie: player.cookie, body: {} })
    await call(`/api/v1/campaigns/${tableId}`, {
      method: 'PATCH',
      cookie: gm.cookie,
      body: { recurrenceAnchor: Math.floor(Date.now() / 1000) + 7 * 86_400, intervalWeeks: 1 }
    })
    await call(`/api/v1/campaigns/${tableId}/transition`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { to: 'RUNNING' }
    })
    await materialiseHorizon(bindings(), new Date())
    await drainJobs(bindings())
    const evening = await db(env)
      .select({ id: schema.sessions.id, startsAt: schema.sessions.startsAt })
      .from(schema.sessions)
      .where(eq(schema.sessions.campaignId, tableId))
      .orderBy(schema.sessions.startsAt)
      .get()
    if (!evening) throw new Error('no evening')

    // Pip can't make it: on a table with no quorum, that puts it on hold.
    const out = await call(`/api/v1/sessions/${evening.id}/rsvp`, {
      method: 'PUT',
      cookie: player.cookie,
      body: { intent: 'out' }
    })
    expect(out.status).toBe(200)
    await drainJobs(bindings())

    const inbox = (await (await call('/api/v1/me/inbox', { cookie: gm.cookie })).json()) as {
      items: { kind: string; id: string }[]
    }
    expect(inbox.items.map(item => item.id)).toContain(`on-hold:${evening.id}`)

    const called = await call(`/api/v1/sessions/${evening.id}/gm-call`, {
      method: 'POST',
      cookie: gm.cookie,
      body: { choice: 'cancel', startsAt: evening.startsAt }
    })
    expect(called.status).toBe(200)
    expect(((await called.json()) as { outcome: string }).outcome).toBe('cancelled')
    await drainJobs(bindings())
    expect(discord).toEqual([])
  })
})
