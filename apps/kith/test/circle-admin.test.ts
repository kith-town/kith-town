import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { SETTING_KEYS, getSetting } from '../src/db/settings.ts'
import { resetSettings } from './reset-settings.ts'
import { api, as } from './helpers.ts'
import { bothIds } from './rows.ts'

/**
 * A circle's own administration on its page: its settings, its changes, its
 * sign-ups and door. Each circle's, for whoever runs it, and nobody else's.
 */
const app = createApp()

type Settings = { settings: { key: string; value: unknown }[] }
type Door = { rows: { person: { id: string } }[] }
type Changes = {
  rows: { action: string; targetType: string; targetId: string; line: string }[]
  cursor: string | null
}

beforeEach(async () => {
  globalThis.fetch = (async () => Response.json({ roles: [] })) as typeof fetch
  for (const table of [
    'audit_log',
    'signups',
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
  await env.DB.prepare("UPDATE circles SET owner_user_id = 'owner-1' WHERE id = ?")
    .bind(FIRST_CIRCLE_ID)
    .run()
  await db(env)
    .insert(schema.circles)
    .values({ id: 'second', name: 'Second', slug: 'second' })
    .onConflictDoNothing()
  await env.DB.prepare(
    "UPDATE circles SET owner_user_id = 'owner-2', guild_id = NULL WHERE id = 'second'"
  ).run()
  for (const id of ['owner-1', 'owner-2', 'gm-1', 'p-1']) {
    await db(env)
      .insert(schema.users)
      .values({ ...bothIds(id), username: `u${id}`, feedToken: `t${id}` })
  }
  await db(env)
    .insert(schema.games)
    .values([
      { id: 'mothership', name: 'Mothership', circleId: FIRST_CIRCLE_ID },
      { id: 'theirs', name: 'Theirs', circleId: 'second' }
    ])
  await db(env)
    .insert(schema.campaigns)
    .values([
      {
        id: 'hollowmere',
        name: 'Hollowmere',
        kind: 'run',
        circleId: FIRST_CIRCLE_ID,
        state: 'FORMING'
      },
      { id: 'elsewhere', name: 'Elsewhere', kind: 'run', circleId: 'second', state: 'RUNNING' }
    ])
  await db(env)
    .insert(schema.campaignMembers)
    .values([
      { campaignId: 'hollowmere', userId: 'gm-1', role: 'gm' },
      { campaignId: 'hollowmere', userId: 'p-1', role: 'player' }
    ])
})

const H = SETTING_KEYS.horizonSessions
const settingValue = (body: Settings, key: string) => body.settings.find(s => s.key === key)?.value

describe("a circle's settings", () => {
  it("are each circle's own, read and changed by whoever runs it", async () => {
    const first = await api(
      'PUT',
      `/circles/${FIRST_CIRCLE_ID}/settings/${H}`,
      await as('owner-1'),
      { value: 3 }
    )
    expect(first.status).toBe(200)
    expect(settingValue((await first.json()) as Settings, H)).toBe(3)
    const second = await api('PUT', `/circles/second/settings/${H}`, await as('owner-2'), {
      value: 6
    })
    expect(settingValue((await second.json()) as Settings, H)).toBe(6)
    expect(await getSetting(env, H, FIRST_CIRCLE_ID)).toBe(3)
    expect(await getSetting(env, H, 'second')).toBe(6)
    const read = await api('GET', '/circles/second/settings', await as('owner-2'))
    expect(settingValue((await read.json()) as Settings, H)).toBe(6)
    const audit = await db(env)
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, 'setting.update'))
      .all()
    expect(
      audit.map(a => [a.actorUserId, (a.detail as { circleId: string }).circleId]).sort()
    ).toEqual([
      ['owner-1', FIRST_CIRCLE_ID],
      ['owner-2', 'second']
    ])
  })

  it('are filled in only where nobody has chosen, whatever the browser last read', async () => {
    const Z = SETTING_KEYS.timezone
    const cookie = await as('owner-2')
    const fill = async (value: string) => {
      const res = await api('PUT', `/circles/second/settings/${Z}`, cookie, {
        value,
        onlyIfUnset: true
      })
      expect(res.status).toBe(200)
      return settingValue((await res.json()) as Settings, Z)
    }
    expect(await fill('America/New_York')).toBe('America/New_York')
    expect(await fill('Asia/Tokyo')).toBe('America/New_York')
    expect(await getSetting(env, Z, 'second')).toBe('America/New_York')
    // Nothing changed the second time, so nothing says it did.
    const audit = await db(env)
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, 'setting.update'))
      .all()
    expect(audit).toMatchObject([
      {
        actorUserId: 'owner-2',
        targetType: 'setting',
        targetId: Z,
        detail: { before: null, after: 'America/New_York', circleId: 'second' }
      }
    ])
  })

  it("refuses a key Kith doesn't read, a read-only one, and a bad value", async () => {
    const cookie = await as('owner-1')
    expect(
      (await api('PUT', `/circles/${FIRST_CIRCLE_ID}/settings/made.up`, cookie, { value: 1 }))
        .status
    ).toBe(400)
    expect(
      (
        await api('PUT', `/circles/${FIRST_CIRCLE_ID}/settings/${SETTING_KEYS.guildId}`, cookie, {
          value: '1'
        })
      ).status
    ).toBe(400)
    expect(
      (await api('PUT', `/circles/${FIRST_CIRCLE_ID}/settings/${H}`, cookie, { value: -1 })).status
    ).toBe(400)
  })

  it("are nobody else's: a campaign's GM, a player, another circle's owner, nobody signed in", async () => {
    for (const who of ['gm-1', 'p-1', 'owner-2']) {
      const cookie = await as(who)
      expect((await api('GET', `/circles/${FIRST_CIRCLE_ID}/settings`, cookie)).status).toBe(404)
      expect(
        (await api('PUT', `/circles/${FIRST_CIRCLE_ID}/settings/${H}`, cookie, { value: 2 })).status
      ).toBe(404)
      expect((await api('GET', `/circles/${FIRST_CIRCLE_ID}/changes`, cookie)).status).toBe(404)
      expect((await api('GET', `/circles/${FIRST_CIRCLE_ID}/door`, cookie)).status).toBe(404)
    }
    expect((await api('GET', `/circles/${FIRST_CIRCLE_ID}/settings`)).status).toBe(401)
    expect(
      (
        await api(
          'PUT',
          `/circles/${FIRST_CIRCLE_ID}/settings/${H}`,
          await as('owner-1'),
          { value: 2 },
          { origin: 'https://evil.test' }
        )
      ).status
    ).toBe(403)
  })
})

describe("a circle's Discord ids", () => {
  it("can't be another circle's channel or role", async () => {
    const S = SETTING_KEYS.schedulingChannelId
    const theirs = '111111111111111111'
    expect(
      (
        await api('PUT', `/circles/${FIRST_CIRCLE_ID}/settings/${S}`, await as('owner-1'), {
          value: theirs
        })
      ).status
    ).toBe(200)
    for (const key of [
      S,
      SETTING_KEYS.stagingChannelId,
      SETTING_KEYS.approvalsChannelId,
      SETTING_KEYS.inviteChannelId
    ]) {
      const res = await api('PUT', `/circles/second/settings/${key}`, await as('owner-2'), {
        value: theirs
      })
      expect(res.status, key).toBe(400)
    }
    expect(await getSetting(env, SETTING_KEYS.stagingChannelId, 'second')).toBeUndefined()
    // Its own server's channel is fine.
    expect(
      (
        await api(
          'PUT',
          `/circles/second/settings/${SETTING_KEYS.stagingChannelId}`,
          await as('owner-2'),
          { value: '222222222222222222' }
        )
      ).status
    ).toBe(200)
  })

  it('keep Staging and scheduling apart', async () => {
    const cookie = await as('owner-1')
    expect(
      (
        await api(
          'PUT',
          `/circles/${FIRST_CIRCLE_ID}/settings/${SETTING_KEYS.schedulingChannelId}`,
          cookie,
          { value: '444444444444444444' }
        )
      ).status
    ).toBe(200)
    expect(
      (
        await api(
          'PUT',
          `/circles/${FIRST_CIRCLE_ID}/settings/${SETTING_KEYS.stagingChannelId}`,
          cookie,
          { value: '444444444444444444' }
        )
      ).status
    ).toBe(400)
  })

  it("can't be another circle's campaign's channel either", async () => {
    await env.DB.prepare(
      "UPDATE campaigns SET discord_channel_id = '333333333333333333' WHERE id = 'hollowmere'"
    ).run()
    const res = await api(
      'PUT',
      `/circles/second/settings/${SETTING_KEYS.schedulingChannelId}`,
      await as('owner-2'),
      { value: '333333333333333333' }
    )
    expect(res.status).toBe(400)
  })
})

describe("a circle's changes", () => {
  it('names its times on the clock the rest of Kith uses when it has no time zone', async () => {
    await db(env).insert(schema.auditLog).values({
      id: 'moved',
      actorUserId: 'owner-2',
      action: 'campaign.update',
      targetType: 'campaign',
      targetId: 'elsewhere',
      createdAt: 1_784_055_600
    })
    const changes = (await (
      await api('GET', '/circles/second/changes', await as('owner-2'))
    ).json()) as Changes
    // 19:00 UTC in July is 20:00 in London, the default.
    expect(changes.rows.map(row => row.line).join()).toContain('20:00')
  })

  it("shows only that circle's rows, each with its line", async () => {
    await env.DB.prepare(
      `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail, created_at) VALUES
        ('a1', 'gm-1', 'campaign.update', 'campaign', 'hollowmere', '{"before":"a","after":"b"}', 100),
        ('a2', 'owner-2', 'campaign.update', 'campaign', 'elsewhere', '{}', 101),
        ('a3', 'owner-1', 'game.update', 'game', 'mothership', '{}', 102),
        ('a4', 'owner-2', 'game.update', 'game', 'theirs', '{}', 103),
        ('a5', 'owner-1', 'setting.update', 'setting', 'timezone', '{"before":null,"after":"Europe/London"}', 104),
        ('a6', 'owner-2', 'setting.update', 'setting', 'timezone', '{"after":"UTC","circleId":"second"}', 105),
        ('a7', 'owner-2', 'organiser.add', 'circle', 'second', '{"userId":"p-1"}', 106),
        ('a8', 'owner-1', 'server.let-in', 'user', 'p-1', '{}', 107),
        ('a9', 'p-1', 'feed.rotate', 'user', 'p-1', '{}', 108),
        ('b1', 'owner-2', 'page.put', 'page', 'game:hollowmere:rules', '{}', 109),
        ('b2', 'owner-2', 'link.add', 'link', 'l-1', '{"targetType":"game","targetId":"hollowmere"}', 110),
        ('b3', 'owner-2', 'page.put', 'page', 'campaign:hollowmerex:rules', '{}', 111)`
    ).run()
    const first = (await (
      await api('GET', `/circles/${FIRST_CIRCLE_ID}/changes`, await as('owner-1'))
    ).json()) as Changes
    expect(first.rows.map(r => r.targetId)).toEqual(['p-1', 'timezone', 'mothership', 'hollowmere'])
    expect(first.rows.at(-1)?.line).toContain('campaign hollowmere update a → b')
    const second = (await (
      await api('GET', '/circles/second/changes', await as('owner-2'))
    ).json()) as Changes
    expect(second.rows.map(r => r.targetId)).toEqual(['second', 'timezone', 'theirs', 'elsewhere'])
    const paged = (await (
      await api('GET', '/circles/second/changes?limit=3', await as('owner-2'))
    ).json()) as Changes
    expect(paged.rows).toHaveLength(3)
    const rest = (await (
      await api(
        'GET',
        `/circles/second/changes?limit=3&cursor=${encodeURIComponent(paged.cursor!)}`,
        await as('owner-2')
      )
    ).json()) as Changes
    expect(rest).toMatchObject({ rows: [{ targetId: 'elsewhere' }], cursor: null })
  })
})

describe("a circle's sign-ups and door", () => {
  it("keeps each circle's door its own, and the funnel the first circle's", async () => {
    await env.DB.prepare('DELETE FROM server_requests').run()
    await db(env)
      .insert(schema.serverRequests)
      .values([
        { userId: 'p-1', circleId: FIRST_CIRCLE_ID, state: 'pending' },
        { userId: 'gm-1', circleId: 'second', state: 'pending' }
      ])
    expect(
      (await api('GET', `/circles/${FIRST_CIRCLE_ID}/signups`, await as('owner-1'))).status
    ).toBe(200)
    const first = (await (
      await api('GET', `/circles/${FIRST_CIRCLE_ID}/door`, await as('owner-1'))
    ).json()) as Door
    expect(first.rows.map(r => r.person.id)).toEqual(['p-1'])
    const second = (await (
      await api('GET', '/circles/second/door', await as('owner-2'))
    ).json()) as Door
    expect(second.rows.map(r => r.person.id)).toEqual(['gm-1'])
    expect((await api('GET', '/circles/second/signups', await as('owner-2'))).status).toBe(404)
    await env.DB.prepare('DELETE FROM server_requests').run()
  })
})
