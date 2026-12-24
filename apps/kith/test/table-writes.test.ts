import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { api, as } from './helpers.ts'
import { bothIds } from './rows.ts'

/**
 * The writes the console made for the site, under /v1: a table's visibility,
 * links, pages and forming poll, for its GMs and its circle; a game's catalog
 * entry, for its circle.
 */
const app = createApp()

type SessionPlan = {
  sessionId: string
  state: string
  roster: { userId: string; intent: string | null }[]
  can: Record<string, boolean>
  openPollIds: string[]
}

beforeEach(async () => {
  globalThis.fetch = (async () =>
    Response.json({ roles: [], id: 'msg-1', channel_id: 'chan-1' })) as typeof fetch
  for (const table of [
    'links',
    'pages',
    'date_polls',
    'attendance',
    'sessions',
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
  const later = Math.floor(Date.now() / 1000) + 7 * 86_400
  await db(env)
    .insert(schema.sessions)
    .values([
      {
        id: 'h-next',
        kind: 'campaign_session',
        campaignId: 'hollowmere',
        startsAt: later,
        endsAt: later + 3600
      },
      {
        id: 'h-played',
        kind: 'campaign_session',
        campaignId: 'hollowmere',
        state: 'PLAYED',
        startsAt: later - 30 * 86_400,
        endsAt: later - 30 * 86_400 + 3600
      },
      {
        id: 'e-next',
        kind: 'campaign_session',
        campaignId: 'elsewhere',
        startsAt: later,
        endsAt: later + 3600
      }
    ])
  await db(env)
    .insert(schema.attendance)
    .values({ sessionId: 'h-next', userId: 'p-1', intent: 'out' })
})

describe("a campaign's own writes", () => {
  it("sets who may see it, for its GM, and nobody else's", async () => {
    expect(
      (
        await api('PUT', '/tables/campaign/hollowmere/listing', await as('gm-1'), {
          visibility: 'members'
        })
      ).status
    ).toBe(200)
    const row = await db(env)
      .select()
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, 'hollowmere'))
      .get()
    expect(row?.visibility).toBe('members')
    for (const who of ['p-1', 'owner-2']) {
      expect(
        (
          await api('PUT', '/tables/campaign/hollowmere/listing', await as(who), {
            visibility: 'public'
          })
        ).status
      ).toBe(404)
    }
    expect(
      (
        await api('PUT', '/tables/campaign/hollowmere/listing', await as('gm-1'), {
          visibility: 'everyone'
        })
      ).status
    ).toBe(400)
  })

  it("adds and removes its links, and never another campaign's", async () => {
    const cookie = await as('owner-1')
    const added = await api('POST', '/tables/campaign/hollowmere/links', cookie, {
      label: 'Sheets',
      url: 'https://example.test/s',
      kind: 'sheet'
    })
    expect(added.status).toBe(201)
    const { id } = (await added.json()) as { id: string }
    expect(
      (await api('DELETE', `/tables/campaign/elsewhere/links/${id}`, await as('owner-2'), {}))
        .status
    ).toBe(404)
    expect(
      (await api('DELETE', `/tables/campaign/hollowmere/links/${id}`, cookie, {})).status
    ).toBe(200)
    expect(await db(env).select().from(schema.links).all()).toEqual([])
    expect(
      (
        await api('POST', '/tables/campaign/hollowmere/links', await as('p-1'), {
          label: 'x',
          url: 'https://example.test'
        })
      ).status
    ).toBe(404)
  })

  it('writes and deletes its knowledge pages', async () => {
    const cookie = await as('gm-1')
    expect(
      (
        await api('PUT', '/tables/campaign/hollowmere/pages/house-rules', cookie, {
          title: 'House rules',
          body: 'Be kind.'
        })
      ).status
    ).toBe(200)
    expect(
      (
        await api('PUT', '/tables/campaign/hollowmere/pages/Bad Slug', cookie, {
          title: 'x',
          body: ''
        })
      ).status
    ).toBe(400)
    // The campaign's Party tab is at that address.
    expect(
      (
        await api('PUT', '/tables/campaign/hollowmere/pages/party', cookie, {
          title: 'Party',
          body: ''
        })
      ).status
    ).toBe(400)
    expect(
      (await api('DELETE', '/tables/campaign/hollowmere/pages/house-rules', cookie, {})).status
    ).toBe(200)
    expect(
      (await api('DELETE', '/tables/campaign/hollowmere/pages/house-rules', cookie, {})).status
    ).toBe(404)
  })

  it("opens a forming campaign's date poll", async () => {
    await setSetting(env, SETTING_KEYS.schedulingChannelId, 'chan-1', FIRST_CIRCLE_ID)
    const res = await api('POST', '/campaigns/hollowmere/poll', await as('gm-1'), {
      dates: '2027-01-09 19:00'
    })
    expect(res.status).toBe(201)
    const polls = await db(env).select().from(schema.datePolls).all()
    expect(polls).toMatchObject([
      { campaignId: 'hollowmere', targetSessionId: null, openedBy: 'gm-1' }
    ])
    expect(
      (
        await api('POST', '/campaigns/hollowmere/poll', await as('p-1'), {
          dates: '2027-01-09 19:00'
        })
      ).status
    ).toBe(404)
  })
})

describe("a game's catalog entry", () => {
  it('is changed by whoever runs its circle, and only there', async () => {
    expect(
      (
        await api(
          'PATCH',
          `/circles/${FIRST_CIRCLE_ID}/games/mothership/catalog`,
          await as('owner-1'),
          { category: 'board' }
        )
      ).status
    ).toBe(200)
    expect(
      (await db(env).select().from(schema.games).where(eq(schema.games.id, 'mothership')).get())
        ?.category
    ).toBe('board')
    expect(
      (
        await api(
          'PATCH',
          `/circles/${FIRST_CIRCLE_ID}/games/theirs/catalog`,
          await as('owner-1'),
          { category: 'board' }
        )
      ).status
    ).toBe(404)
    expect(
      (
        await api(
          'PATCH',
          `/circles/${FIRST_CIRCLE_ID}/games/mothership/catalog`,
          await as('gm-1'),
          { category: 'ttrpg' }
        )
      ).status
    ).toBe(404)
    expect(
      (
        await api(
          'PATCH',
          `/circles/${FIRST_CIRCLE_ID}/games/mothership/catalog`,
          await as('owner-1'),
          {}
        )
      ).status
    ).toBe(400)
  })
})
