import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { MAX_TOKENS, hashToken, holderOf } from '../src/api/tokens.ts'
import { deleteUserData } from '../src/privacy/delete.ts'
import { resetSettings } from './reset-settings.ts'
import { as, testEnv } from './helpers.ts'
import { bothIds } from './rows.ts'

/**
 * API tokens and `api.kith.town/v1`, the token door. What matters: a token is
 * shown once and kept only as a hash; only kith.town's own door makes, lists
 * or revokes them; a token reads as its person and answers as a player, never
 * runs a table; a wrong or revoked token is refused, not read as nobody.
 */
const app = createApp()
const later = Math.floor(Date.now() / 1000) + 7 * 86_400

const tEnv = () => testEnv({ PUBLIC_ORIGIN: 'https://kith.town' })

function site(path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  const headers: Record<string, string> = {}
  if (init.cookie) headers.cookie = init.cookie
  if (init.body !== undefined) headers['content-type'] = 'application/json'
  return app.fetch(
    new Request(`https://kith.town/api/v1${path}`, {
      method: init.method ?? 'GET',
      headers,
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) })
    }),
    tEnv()
  )
}

function door(
  path: string,
  init: { method?: string; body?: unknown; token?: string; headers?: Record<string, string> } = {}
) {
  const headers: Record<string, string> = { ...init.headers }
  if (init.token) headers.authorization = `Bearer ${init.token}`
  if (init.body !== undefined) headers['content-type'] = 'application/json'
  return app.fetch(
    new Request(`https://api.kith.town${path}`, {
      method: init.method ?? 'GET',
      headers,
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) })
    }),
    tEnv()
  )
}

async function make(name: string, userId = '1003') {
  const res = await site('/me/tokens', {
    method: 'POST',
    body: { name },
    cookie: await as(userId)
  })
  return {
    res,
    made: (await res.json()) as {
      id: string
      name: string
      token: string
      lastUsedAt: number | null
    }
  }
}

async function wipe() {
  for (const table of [
    'api_tokens',
    'attendance',
    'sessions',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
}

beforeEach(async () => {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (/\/members\/\d+/.test(url)) return Response.json({ roles: [] })
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch
  await wipe()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await db(env)
    .insert(schema.users)
    .values([
      { ...bothIds('1001'), username: 'ada', globalName: 'Ada', feedToken: 't-1001' },
      { ...bothIds('1003'), username: 'rowan', globalName: 'Rowan', feedToken: 't-1003' }
    ])
  await db(env)
    .insert(schema.campaigns)
    .values([
      {
        id: 'umbra',
        name: 'Umbra',
        kind: 'run',
        state: 'RUNNING',
        visibility: 'public',
        circleId: FIRST_CIRCLE_ID
      },
      {
        id: 'quiet',
        name: 'Quiet',
        kind: 'run',
        state: 'RUNNING',
        visibility: 'members',
        circleId: FIRST_CIRCLE_ID
      }
    ])
  await db(env)
    .insert(schema.campaignMembers)
    .values([
      { campaignId: 'umbra', userId: '1001', role: 'gm' },
      { campaignId: 'umbra', userId: '1003', role: 'player' },
      { campaignId: 'quiet', userId: '1003', role: 'player' }
    ])
  await db(env)
    .insert(schema.sessions)
    .values({
      id: 'u-next',
      kind: 'campaign_session',
      campaignId: 'umbra',
      startsAt: later,
      endsAt: later + 3600
    })
})

afterEach(async () => {
  await wipe()
})

describe('making tokens, on kith.town', () => {
  it('shows a token once and keeps only its hash', async () => {
    const { res, made } = await make('my script')
    expect(res.status).toBe(201)
    expect(made.token).toMatch(/^kith_[A-Za-z0-9_-]{40,}$/)
    expect(made).toMatchObject({ name: 'my script', lastUsedAt: null })
    const row = await env.DB.prepare('SELECT hash FROM api_tokens WHERE id = ?')
      .bind(made.id)
      .first<{ hash: string }>()
    expect(row?.hash).toBe(await hashToken(made.token))
    expect(JSON.stringify(await env.DB.prepare('SELECT * FROM api_tokens').all())).not.toContain(
      made.token
    )

    const list = (await (await site('/me/tokens', { cookie: await as('1003') })).json()) as {
      tokens: Record<string, unknown>[]
    }
    expect(list.tokens).toEqual([
      { id: made.id, name: 'my script', createdAt: expect.any(Number), lastUsedAt: null }
    ])
  })

  it('lists and revokes only your own', async () => {
    const { made } = await make("rowan's")
    const ada = await as('1001')
    expect(
      ((await (await site('/me/tokens', { cookie: ada })).json()) as { tokens: unknown[] }).tokens
    ).toEqual([])
    expect(
      (await site(`/me/tokens/${made.id}`, { method: 'DELETE', body: {}, cookie: ada })).status
    ).toBe(404)
    const res = await site(`/me/tokens/${made.id}`, {
      method: 'DELETE',
      body: {},
      cookie: await as('1003')
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ tokens: [] })
  })

  it('wants a name, a sign-in, JSON from Kith, and room', async () => {
    const rowan = await as('1003')
    expect(
      (await site('/me/tokens', { method: 'POST', body: { name: '  ' }, cookie: rowan })).status
    ).toBe(400)
    expect((await site('/me/tokens', { method: 'POST', body: { name: 'x' } })).status).toBe(401)
    expect((await site('/me/tokens')).status).toBe(401)
    for (let i = 0; i < MAX_TOKENS; i++) expect((await make(`t${i}`)).res.status).toBe(201)
    expect((await make('one too many')).res.status).toBe(409)
  })

  it("goes when its person's data is deleted", async () => {
    const { made } = await make('doomed')
    const receipt = await deleteUserData(tEnv(), '1003')
    expect(receipt.removed.api_tokens).toBe(1)
    expect(await holderOf(tEnv(), made.token, new Date())).toBeUndefined()
  })
})

describe('api.kith.town/v1, the token door', () => {
  it("reads as the token's person", async () => {
    const { made } = await make('reader')
    const me = await door('/v1/me', { token: made.token })
    expect(me.status).toBe(200)
    expect(await me.json()).toMatchObject({ user: { id: '1003' } })
    expect((await door('/v1/campaigns/quiet', { token: made.token })).status).toBe(200)
    expect((await door('/v1/campaigns/quiet')).status).toBe(404)
    expect((await door('/v1/campaigns/umbra')).status).toBe(200)
  })

  it('marks a token used, to the hour', async () => {
    const { made } = await make('reader')
    await door('/v1/me', { token: made.token })
    const row = await env.DB.prepare('SELECT last_used_at FROM api_tokens WHERE id = ?')
      .bind(made.id)
      .first<{ last_used_at: number }>()
    expect(row?.last_used_at).toBe(Math.floor(Date.now() / 1000 / 3600) * 3600)
  })

  it('refuses a wrong or revoked token rather than reading it as nobody', async () => {
    const { made } = await make('short-lived')
    for (const token of ['kith_nope', 'not-even-a-kith-token']) {
      const res = await door('/v1/campaigns/umbra', { token })
      expect(res.status).toBe(401)
      expect(res.headers.get('www-authenticate')).toContain('Bearer')
    }
    expect(
      (await door('/v1/campaigns/umbra', { headers: { authorization: 'Basic abc' } })).status
    ).toBe(401)
    await site(`/me/tokens/${made.id}`, {
      method: 'DELETE',
      body: {},
      cookie: await as('1003')
    })
    expect((await door('/v1/me', { token: made.token })).status).toBe(401)
  })

  it("takes a player's answer, from any origin", async () => {
    const { made } = await make('answers')
    const res = await door('/v1/sessions/u-next/rsvp', {
      method: 'PUT',
      token: made.token,
      body: { intent: 'out' },
      headers: { origin: 'https://somebodys-tool.example' }
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    const row = await env.DB.prepare(
      "SELECT intent FROM attendance WHERE session_id = 'u-next' AND user_id = '1003'"
    ).first<{ intent: string }>()
    expect(row?.intent).toBe('out')
  })

  it('never runs a campaign, even for its GM, and never touches tokens', async () => {
    const { made } = await make("gm's", '1001')
    for (const [method, path, body] of [
      ['PATCH', '/v1/campaigns/umbra', { name: 'Mine now' }],
      ['POST', '/v1/sessions/u-next/cancel', {}],
      ['POST', '/v1/me/tokens', { name: 'another' }],
      ['GET', '/v1/me/tokens', undefined],
      ['GET', '/v1/me/data', undefined],
      // Spelled the way Hono reads it, so an escape can't walk past the check.
      ['GET', '/v1/me/%64ata', undefined],
      ['GET', '/v1/me/%74okens', undefined],
      // A server's channels, roles and people are for the dashboard's pickers only.
      ['GET', '/v1/circles/umbra-circle/server', undefined],
      ['GET', '/v1/circles/umbra-circle/server/people?q=a', undefined]
    ] as const) {
      const res = await door(path, {
        method,
        token: made.token,
        ...(body === undefined ? {} : { body })
      })
      expect(res.status, `${method} ${path}`).toBe(403)
    }
    expect(await env.DB.prepare("SELECT name FROM campaigns WHERE id = 'umbra'").first()).toEqual({
      name: 'Umbra'
    })
  })

  it('answers a preflight, says where the contract is, and nothing outside /v1', async () => {
    const pre = await door('/v1/me', {
      method: 'OPTIONS',
      headers: { origin: 'https://x.example', 'access-control-request-method': 'PUT' }
    })
    expect(pre.status).toBe(204)
    expect(pre.headers.get('access-control-allow-headers')).toContain('authorization')
    expect(await (await door('/')).json()).toMatchObject({
      contract: 'https://api.kith.town/v1/openapi.json'
    })
    expect((await door('/v1/openapi.json')).status).toBe(200)
    expect((await door('/console/login')).status).toBe(404)
    expect((await door('/inbox')).status).toBe(404)
  })
})
