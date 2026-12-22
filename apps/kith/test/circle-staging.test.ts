import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Env } from '../src/env.ts'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { schedulingChannel } from '../src/projection/staging.ts'
import { InvalidCampaign, createCampaign } from '../src/campaigns/write.ts'
import { resetSettings } from './reset-settings.ts'
import { api, as } from './helpers.ts'
import { bothIds } from './rows.ts'

/**
 * A test circle: a second server connected so Kith can be watched working
 * without its tables reaching anybody. Everything made in it is a test, it is
 * chosen before anything is scheduled, and Kith's own circle is never one.
 */
const app = createApp()

const staging = async (table: 'campaigns' | 'games', id: string) =>
  (await db(env).select().from(schema[table]).where(eq(schema[table].id, id)).get())?.staging

beforeEach(async () => {
  globalThis.fetch = (async () => Response.json({ roles: [] })) as typeof fetch
  for (const table of [
    'audit_log',
    'sessions',
    'date_polls',
    'campaign_members',
    'campaigns',
    'games',
    'sign_in_sessions',
    'sign_in_accounts',
    'users',
    'circle_organisers'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await env.DB.prepare("UPDATE circles SET owner_user_id = 'owner-1', staging = 0 WHERE id = ?")
    .bind(FIRST_CIRCLE_ID)
    .run()
  await db(env)
    .insert(schema.circles)
    .values({ id: 'second', name: 'Second', slug: 'second' })
    .onConflictDoNothing()
  await env.DB.prepare(
    "UPDATE circles SET owner_user_id = 'owner-2', guild_id = NULL, staging = 0 WHERE id = 'second'"
  ).run()
  for (const id of ['owner-1', 'owner-2']) {
    await db(env)
      .insert(schema.users)
      .values({ ...bothIds(id), username: `u${id}`, feedToken: `t${id}` })
  }
  await db(env).insert(schema.games).values({ id: 'cairn', name: 'Cairn', circleId: 'second' })
  await db(env).insert(schema.campaigns).values({
    id: 'hollowmere',
    name: 'Hollowmere',
    kind: 'run',
    circleId: 'second',
    state: 'FORMING'
  })
})

afterEach(async () => {
  await env.DB.prepare('UPDATE circles SET staging = 0').run()
})

describe('making a circle a test circle', () => {
  it("makes every campaign and game in it a test, under its runner's name", async () => {
    const res = await api('PUT', '/circles/second/staging', await as('owner-2'), { staging: true })
    expect(res.status).toBe(200)
    expect(await staging('campaigns', 'hollowmere')).toBe(1)
    expect(await staging('games', 'cairn')).toBe(1)
    const me = (await (await api('GET', '/me', await as('owner-2'))).json()) as {
      circles: { id: string; staging: boolean }[]
    }
    expect(me.circles.find(c => c.id === 'second')?.staging).toBe(true)
    const audit = await db(env)
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, 'circle.staging'))
      .all()
    expect(audit).toMatchObject([
      { actorUserId: 'owner-2', targetId: 'second', detail: { before: false, after: true } }
    ])
  })

  it('makes what is made in it afterwards a test, and keeps it one', async () => {
    const cookie = await as('owner-2')
    await api('PUT', '/circles/second/staging', cookie, { staging: true })

    const made = (await (
      await api('POST', '/circles/second/campaigns', cookie, { name: 'Umbra' })
    ).json()) as { id: string }
    expect(await staging('campaigns', made.id)).toBe(1)
    expect(
      (await api('POST', '/circles/second/games', cookie, { name: 'Mothership' })).status
    ).toBe(201)
    expect(
      (await db(env).select().from(schema.games).where(eq(schema.games.name, 'Mothership')).get())
        ?.staging
    ).toBe(1)

    expect((await api('PATCH', `/campaigns/${made.id}`, cookie, { staging: false })).status).toBe(
      400
    )
    expect(
      (await api('PUT', '/circles/second/games/cairn', cookie, { name: 'Cairn', staging: false }))
        .status
    ).toBe(400)
    expect(await staging('campaigns', made.id)).toBe(1)
  })

  it('turns back into a real circle, and its campaigns and games with it', async () => {
    const cookie = await as('owner-2')
    await api('PUT', '/circles/second/staging', cookie, { staging: true })
    const made = (await (
      await api('POST', '/circles/second/campaigns', cookie, {
        name: 'Umbra',
        kind: 'run',
        gameId: 'cairn'
      })
    ).json()) as {
      id: string
    }
    expect(await staging('campaigns', made.id)).toBe(1)
    expect((await api('PUT', '/circles/second/staging', cookie, { staging: false })).status).toBe(
      200
    )
    // A table that plays a game, and its game, come back together: neither could be made real alone.
    expect(await staging('campaigns', made.id)).toBe(0)
    expect(await staging('games', 'cairn')).toBe(0)
    expect(await staging('campaigns', 'hollowmere')).toBe(0)
  })

  it('refuses a real campaign asked for in a test circle', async () => {
    const cookie = await as('owner-2')
    await api('PUT', '/circles/second/staging', cookie, { staging: true })
    await expect(
      createCampaign(
        env as Env,
        { name: 'Lantern', kind: 'run', staging: false },
        'owner-2',
        'second'
      )
    ).rejects.toThrow(InvalidCampaign)
  })

  it('is refused once one of its campaigns has something scheduled', async () => {
    await db(env).insert(schema.sessions).values({
      id: 's1',
      kind: 'campaign_session',
      campaignId: 'hollowmere',
      startsAt: 2_000_000_000,
      endsAt: 2_000_003_600
    })
    const res = await api('PUT', '/circles/second/staging', await as('owner-2'), { staging: true })
    expect(res.status).toBe(409)
    expect(await staging('campaigns', 'hollowmere')).toBe(0)
  })

  it("is never Kith's own circle, and nobody else's to change", async () => {
    expect(
      (
        await api('PUT', `/circles/${FIRST_CIRCLE_ID}/staging`, await as('owner-1'), {
          staging: true
        })
      ).status
    ).toBe(409)
    expect(
      (await api('PUT', '/circles/second/staging', await as('owner-1'), { staging: true })).status
    ).toBe(404)
    expect((await api('PUT', '/circles/second/staging', undefined, { staging: true })).status).toBe(
      401
    )
    expect(await db(env).select().from(schema.auditLog).all()).toEqual([])
  })
})

describe("where a test circle's campaigns post", () => {
  it("falls back to its scheduling channel, which is a test server's, when it names no Staging channel", async () => {
    await setSetting(env, SETTING_KEYS.schedulingChannelId, 'sched-2', 'second')
    // A real circle's test with no Staging channel has nowhere to post.
    expect(await schedulingChannel(env, true, 'second')).toBeUndefined()
    await api('PUT', '/circles/second/staging', await as('owner-2'), { staging: true })
    expect(await schedulingChannel(env, true, 'second')).toBe('sched-2')
    await setSetting(env, SETTING_KEYS.stagingChannelId, 'staging-2', 'second')
    expect(await schedulingChannel(env, true, 'second')).toBe('staging-2')
    // Kith's own circle never falls back.
    await setSetting(env, SETTING_KEYS.schedulingChannelId, 'sched-1', FIRST_CIRCLE_ID)
    expect(await schedulingChannel(env, true, FIRST_CIRCLE_ID)).toBeUndefined()
  })
})
