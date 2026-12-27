import { usersToWrite } from '../src/db/people-tables.ts'
import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { api, as } from './helpers.ts'
import { addCampaign, bothIds } from './rows.ts'

/**
 * The dashboard's Discord pickers: a circle's channels and roles, and its
 * people found by name, for whoever runs it, so nobody pastes an id.
 */
const app = createApp()

const get = async (path: string, userId: string) => api('GET', path, await as(userId))

beforeEach(async () => {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.endsWith('/channels')) {
      return Response.json([
        { id: 'c-text', name: 'general', type: 0 },
        { id: 'c-voice', name: 'Campaign', type: 2 },
        { id: 'c-cat', name: 'Games', type: 4 }
      ])
    }
    if (url.endsWith('/roles')) {
      return Response.json([
        { id: 'guild-1', name: '@everyone', managed: false },
        { id: 'r-gm', name: 'GM', managed: false },
        { id: 'r-bot', name: 'Kith', managed: true }
      ])
    }
    if (url.includes('/members/search')) return Response.json([])
    return Response.json({ roles: [] })
  }) as typeof fetch
  for (const table of [
    'audit_log',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await env.DB.prepare(
    "UPDATE circles SET owner_user_id = 'owner-1', guild_id = 'guild-1' WHERE id = ?"
  )
    .bind(FIRST_CIRCLE_ID)
    .run()
  await db(env)
    .insert(schema.circles)
    .values({ id: 'second', name: 'Second', slug: 'second' })
    .onConflictDoNothing()
  await env.DB.prepare(
    "UPDATE circles SET owner_user_id = 'owner-2', guild_id = NULL WHERE id = 'second'"
  ).run()
  for (const [id, name] of [
    ['owner-1', 'Owner'],
    ['owner-2', 'Second owner'],
    ['p-1', 'Mara'],
    ['p-2', 'Marcus'],
    ['p-3', '50%off']
  ] as const) {
    await db(env)
      .insert(usersToWrite)
      .values({ ...bothIds(id), username: `u${id}`, globalName: name, feedToken: `t${id}` })
  }
  await addCampaign('elsewhere', { name: 'Elsewhere', circleId: 'second' })
  await db(env)
    .insert(schema.campaignMembers)
    .values(
      ['p-1', 'p-2', 'p-3'].map(userId => ({
        campaignId: 'elsewhere',
        userId,
        role: 'player' as const
      }))
    )
})

describe('GET /v1/circles/{id}/server', () => {
  it("lists the server's text and voice channels and the roles a person can hold", async () => {
    const res = await get(`/circles/${FIRST_CIRCLE_ID}/server`, 'owner-1')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      connected: true,
      channels: [
        { id: 'c-text', name: 'general', voice: false },
        { id: 'c-voice', name: 'Campaign', voice: true }
      ],
      roles: [{ id: 'r-gm', name: 'GM', voiceChannelId: null }]
    })
  })

  it('says a circle with no server is not connected, so the page asks for an id', async () => {
    const res = await get('/circles/second/server', 'owner-2')
    expect(await res.json()).toEqual({ connected: false, channels: [], roles: [] })
  })

  it("shows nothing to somebody who doesn't run the circle", async () => {
    expect((await get('/circles/second/server', 'p-1')).status).toBe(404)
  })
})

describe('GET /v1/circles/{id}/server/people', () => {
  it("finds people at the circle's campaigns by the start of their name", async () => {
    const res = await get('/circles/second/server/people?q=Mar', 'owner-2')
    const body = (await res.json()) as { people: { id: string; name: string }[] }
    expect(body.people.map(p => p.name).sort()).toEqual(['Mara', 'Marcus'])
  })

  it('reads a typed % as a letter, not a wildcard', async () => {
    const all = (await (
      await get(`/circles/second/server/people?q=${encodeURIComponent('%')}`, 'owner-2')
    ).json()) as { people: unknown[] }
    expect(all.people).toEqual([])
    const off = (await (
      await get(`/circles/second/server/people?q=${encodeURIComponent('50%')}`, 'owner-2')
    ).json()) as { people: { id: string }[] }
    expect(off.people.map(p => p.id)).toEqual(['p-3'])
  })

  it("shows nobody to somebody who doesn't run the circle", async () => {
    expect((await get('/circles/second/server/people?q=Mar', 'p-1')).status).toBe(404)
  })
})
