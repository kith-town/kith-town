import { usersToWrite } from '../src/db/people-tables.ts'
import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import {
  BOT_PERMISSIONS,
  MAX_OWNED_CIRCLES,
  issueConnectState,
  readConnectState
} from '../src/circles/connect.ts'
import { SETTING_KEYS, getSetting } from '../src/db/settings.ts'
import { resetSettings } from './reset-settings.ts'
import { as, testEnv, visitor } from './helpers.ts'
import { bothIds } from './rows.ts'

/**
 * Open sign-up: anybody signed in starts a circle and connects their server
 * by adding Kith's bot there. What matters: the server is learned only by
 * exchanging Discord's code, never from the callback's own query; the state
 * is the asker's alone; a server is one circle's; and sign-in stays `identify`.
 */
const app = createApp()
let tokenBody: () => Response
let tokenRequests: Record<string, string>[] = []

const call = visitor()

async function start(name: string, userId = '1001', timezone?: string) {
  const res = await call('/api/v1/circles', {
    method: 'POST',
    body: { name, timezone },
    cookie: await as(userId)
  })
  return {
    res,
    circle: (await res.json()) as { id: string; slug: string; role: string; connected: boolean }
  }
}

async function wipe() {
  await env.DB.prepare('DELETE FROM audit_log').run()
  await env.DB.prepare('DELETE FROM circle_settings').run()
  await env.DB.prepare(`DELETE FROM circles WHERE id <> '${FIRST_CIRCLE_ID}'`).run()
  await env.DB.prepare('DELETE FROM sign_in_sessions').run()
  await env.DB.prepare('DELETE FROM sign_in_accounts').run()
  await env.DB.prepare('DELETE FROM users').run()
  await resetSettings()
}

beforeEach(async () => {
  tokenRequests = []
  tokenBody = () =>
    Response.json({
      access_token: 'x',
      token_type: 'Bearer',
      guild: { id: '777000000000000001', name: 'The Den' }
    })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.includes('/oauth2/token')) {
      tokenRequests.push(Object.fromEntries(new URLSearchParams(String(init?.body))))
      return tokenBody()
    }
    if (/\/members\/\d+/.test(url)) return Response.json({ roles: [] })
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch
  await wipe()
  await db(env)
    .insert(usersToWrite)
    .values([
      { ...bothIds('1001'), username: 'ada', globalName: 'Ada', feedToken: 't-1001' },
      { ...bothIds('1002'), username: 'grace', globalName: 'Grace', feedToken: 't-1002' }
    ])
})

afterEach(async () => {
  await wipe()
})

describe('starting a circle', () => {
  it('makes one owned by whoever started it, with no server yet', async () => {
    const { res, circle } = await start('The Den')
    expect(res.status).toBe(201)
    expect(circle).toMatchObject({
      slug: 'the-den',
      role: 'owner',
      connected: false
    })
    const audit = await env.DB.prepare(
      'SELECT action, actor_user_id FROM audit_log WHERE target_id = ?'
    )
      .bind(circle.id)
      .first()
    expect(audit).toEqual({ action: 'circle.create', actor_user_id: '1001' })
  })

  it('keeps the clock of the browser it was made in, and says when it has none', async () => {
    const { circle } = await start('The Den', '1001', 'America/New_York')
    expect(circle).toMatchObject({ timezone: 'America/New_York', timezoneSet: true })
    expect(await getSetting(env, SETTING_KEYS.timezone, circle.id)).toBe('America/New_York')
    const bare = await start('No clock')
    expect(bare.circle).toMatchObject({ timezone: 'Europe/London', timezoneSet: false })
  })

  it('starts with no clock set when the browser names a zone the Worker does not know', async () => {
    const { res, circle } = await start('The Den', '1001', 'Etc/Unknown-Place')
    expect(res.status).toBe(201)
    expect(circle).toMatchObject({ timezone: 'Europe/London', timezoneSet: false })
    expect(await getSetting(env, SETTING_KEYS.timezone, circle.id)).toBeUndefined()
  })

  it('gives a second circle of the same name its own slug', async () => {
    const first = await start('The Den')
    const second = await start('The Den', '1002')
    expect(second.res.status).toBe(201)
    expect(second.circle.slug).not.toBe(first.circle.slug)
    expect(second.circle.slug).toMatch(/^the-den-/)
  })

  it('wants a sign-in, a name, and room', async () => {
    expect((await call('/api/v1/circles', { method: 'POST', body: { name: 'x' } })).status).toBe(
      401
    )
    expect((await start('   ')).res.status).toBe(400)
    for (let i = 0; i < MAX_OWNED_CIRCLES; i++)
      expect((await start(`Circle ${i}`)).res.status).toBe(201)
    expect((await start('One too many')).res.status).toBe(409)
  })

  it('makes nothing for a session whose person Kith no longer knows', async () => {
    const res = await call('/api/v1/circles', {
      method: 'POST',
      body: { name: 'Orphan' },
      cookie: await as('1999')
    })
    expect(res.status).toBe(401)
    expect(
      await env.DB.prepare("SELECT id FROM circles WHERE owner_user_id = '1999'").first()
    ).toBeNull()
  })
})

describe('connecting its server', () => {
  it('sends the owner to add the bot, asking for no more than a bot needs and nothing about them', async () => {
    const { circle } = await start('The Den')
    const res = await call(`/api/v1/circles/${circle.id}/connect`, {
      cookie: await as('1001')
    })
    expect(res.status).toBe(200)
    const url = new URL(((await res.json()) as { url: string }).url)
    expect(url.origin + url.pathname).toBe('https://discord.com/oauth2/authorize')
    expect(url.searchParams.get('scope')).toBe('bot applications.commands')
    expect(url.searchParams.get('scope')).not.toContain('guilds')
    expect(url.searchParams.get('scope')).not.toContain('identify')
    expect(url.searchParams.get('permissions')).toBe(BOT_PERMISSIONS.toString())
    // Never Administrator (bit 3).
    expect(BOT_PERMISSIONS & 8n).toBe(0n)
    expect(url.searchParams.get('redirect_uri')).toBe('https://kith.test/console/connect/callback')
    expect(
      await readConnectState(testEnv(), url.searchParams.get('state') ?? undefined, new Date())
    ).toEqual({ circleId: circle.id, userId: '1001' })
  })

  it('is only for whoever runs the circle', async () => {
    const { circle } = await start('The Den')
    expect(
      (await call(`/api/v1/circles/${circle.id}/connect`, { cookie: await as('1002') })).status
    ).toBe(404)
    expect((await call(`/api/v1/circles/${circle.id}/connect`)).status).toBe(401)
  })

  it('connects the server Discord names when the code is exchanged', async () => {
    const { circle } = await start('The Den')
    const state = await issueConnectState(testEnv(), circle.id, '1001', new Date())
    const res = await call(`/console/connect/callback?code=c-1&state=${state}&guild_id=999`, {
      cookie: await as('1001')
    })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`/circles/${circle.id}/settings?connect=connected`)
    expect(tokenRequests[0]).toMatchObject({
      grant_type: 'authorization_code',
      code: 'c-1',
      redirect_uri: 'https://kith.test/console/connect/callback'
    })
    // Discord's answer, not the query's guild_id.
    expect(await getSetting(testEnv(), SETTING_KEYS.guildId, circle.id)).toBe('777000000000000001')
    const row = await env.DB.prepare('SELECT guild_id FROM circles WHERE id = ?')
      .bind(circle.id)
      .first()
    expect(row).toEqual({ guild_id: '777000000000000001' })
    expect(
      (await call(`/api/v1/circles/${circle.id}/connect`, { cookie: await as('1001') })).status
    ).toBe(409)
  })

  it("refuses a server that is another circle's", async () => {
    await env.DB.prepare(
      `UPDATE circles SET guild_id = '777000000000000001' WHERE id = '${FIRST_CIRCLE_ID}'`
    ).run()
    const { circle } = await start('The Den')
    const state = await issueConnectState(testEnv(), circle.id, '1001', new Date())
    const res = await call(`/console/connect/callback?code=c-1&state=${state}`, {
      cookie: await as('1001')
    })
    expect(res.headers.get('location')).toBe(`/circles/${circle.id}/settings?connect=taken`)
    expect(
      await env.DB.prepare('SELECT guild_id FROM circles WHERE id = ?').bind(circle.id).first()
    ).toEqual({ guild_id: null })
  })

  it('takes a state only from the person it was made for, unexpired and unforged', async () => {
    const { circle } = await start('The Den')
    const state = await issueConnectState(testEnv(), circle.id, '1001', new Date())
    const asGrace = await call(`/console/connect/callback?code=c-1&state=${state}`, {
      cookie: await as('1002')
    })
    expect(asGrace.headers.get('location')).toBe('/circles?connect=expired')
    expect(
      (await call(`/console/connect/callback?code=c-1&state=${state}`)).headers.get('location')
    ).toBe('/circles?connect=expired')
    const old = await issueConnectState(
      testEnv(),
      circle.id,
      '1001',
      new Date(Date.now() - 11 * 60_000)
    )
    expect(
      (
        await call(`/console/connect/callback?code=c-1&state=${old}`, {
          cookie: await as('1001')
        })
      ).headers.get('location')
    ).toBe('/circles?connect=expired')
    const forged = state.replace(/\.[0-9a-f]+$/, `.${'0'.repeat(64)}`)
    expect(
      (
        await call(`/console/connect/callback?code=c-1&state=${forged}`, {
          cookie: await as('1001')
        })
      ).headers.get('location')
    ).toBe('/circles?connect=expired')
    expect(tokenRequests).toEqual([])
  })

  it("says so when Discord's page was cancelled or the code is no good", async () => {
    const { circle } = await start('The Den')
    const state = await issueConnectState(testEnv(), circle.id, '1001', new Date())
    const cancelled = await call(`/console/connect/callback?error=access_denied&state=${state}`, {
      cookie: await as('1001')
    })
    expect(cancelled.headers.get('location')).toBe(
      `/circles/${circle.id}/settings?connect=cancelled`
    )
    tokenBody = () => new Response('bad code', { status: 400 })
    const failed = await call(`/console/connect/callback?code=bad&state=${state}`, {
      cookie: await as('1001')
    })
    expect(failed.headers.get('location')).toBe(`/circles/${circle.id}/settings?connect=failed`)
  })
})

describe('where Kith has seen somebody', () => {
  it('remembers a server with a circle, to the day, and nothing for one without', async () => {
    const { noteVisit } = await import('../src/circles/visits.ts')
    await env.DB.prepare(
      `UPDATE circles SET guild_id = 'g-home' WHERE id = '${FIRST_CIRCLE_ID}'`
    ).run()
    await noteVisit(testEnv(), '1001', 'g-home', new Date('2026-12-14T10:00:00Z'))
    await noteVisit(testEnv(), '1001', 'g-nobody', new Date('2026-12-14T10:00:00Z'))
    await noteVisit(testEnv(), undefined, 'g-home', new Date())
    const seen = await env.DB.prepare(
      "SELECT circle_id FROM circle_visits WHERE user_id = '1001'"
    ).all<{ circle_id: string }>()
    expect(seen.results.map(row => row.circle_id)).toEqual([FIRST_CIRCLE_ID])
    await noteVisit(testEnv(), '1001', 'g-home', new Date('2026-12-15T10:00:00Z'))
    const row = await env.DB.prepare(
      "SELECT seen_at FROM circle_visits WHERE user_id = '1001'"
    ).first<{ seen_at: number }>()
    expect(row?.seen_at).toBe(Date.UTC(2026, 11, 15) / 1000)
    await env.DB.prepare('DELETE FROM circle_visits').run()
    await env.DB.prepare(`UPDATE circles SET guild_id = NULL WHERE id = '${FIRST_CIRCLE_ID}'`).run()
  })
})
