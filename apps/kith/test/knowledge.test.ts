import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { joinForming } from '../src/campaigns/forming-signup.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { makeGm } from './gm.ts'
import { as, call } from './helpers.ts'
import { addPerson } from './rows.ts'

/**
 * Links and knowledge pages. The table's visibility gates the lot, then each
 * row its own: a members-only rules link must never reach a public reader.
 */
const app = createApp()
const ORGANISER_ROLE = 'role-organiser'
const later = Math.floor(Date.now() / 1000) + 7 * 86_400

let roles: Record<string, string[]> = {}

beforeEach(async () => {
  roles = {}
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const member = url.match(/\/members\/(\d+)/)
    if (member) return Response.json({ roles: roles[member[1]!] ?? [] })
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch

  for (const table of [
    'links',
    'pages',
    'attendance',
    'signups',
    'campaign_members',
    'sessions',
    'game_days',
    'campaigns',
    'games',
    'audit_log',
    'sign_in_sessions',
    'sign_in_accounts',
    'users',
    'settings',
    'circle_settings'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)

  await addPerson('1001', 'Ada')
  await addPerson('1002', 'Grace')
  await addPerson('1003', 'Rowan')

  await db(env)
    .insert(schema.games)
    .values([
      { id: 'daggerheart', name: 'Daggerheart', maxPlayers: 5 },
      { id: 'arcs', name: 'Arcs', category: 'board', maxPlayers: 4 }
    ])
  await db(env)
    .insert(schema.campaigns)
    .values([
      {
        id: 'hollowmere',
        name: 'Hollowmere',
        kind: 'run',
        gameId: 'daggerheart',
        capacity: 1,
        visibility: 'public',
        tagline: 'Fog on the water.'
      },
      { id: 'secret', name: 'Secret campaign', kind: 'run', gameId: 'daggerheart' }
    ])
  await db(env)
    .insert(schema.gameDays)
    .values({
      id: 'arcs-afternoon',
      kind: 'single',
      gameId: 'arcs',
      title: 'Arcs afternoon',
      state: 'SEATING',
      startsAt: later,
      endsAt: later + 4 * 3600,
      capacity: 2,
      visibility: 'public'
    })
})

describe('links and pages', () => {
  beforeEach(async () => {
    await makeGm(env, '1003')
    const boss = await as('1003')
    await call('POST', '/api/v1/tables/campaign/hollowmere/links', boss, {
      label: 'Session zero form',
      url: 'https://example.com/form',
      visibility: 'public'
    })
    await call('POST', '/api/v1/tables/campaign/hollowmere/links', boss, {
      label: 'Foundry VTT',
      url: 'https://vtt.example.com',
      kind: 'vtt'
    })
    await call('PUT', '/api/v1/tables/campaign/hollowmere/pages/setting', boss, {
      title: 'The setting',
      body: '# Hollowmere\nA fen town.',
      visibility: 'public'
    })
    await call('PUT', '/api/v1/tables/campaign/hollowmere/pages/house-rules', boss, {
      title: 'House rules',
      body: 'No PvP.'
    })
  })

  it('shows a public reader only the public rows', async () => {
    const table = (await (await call('GET', '/api/v1/tables/campaign/hollowmere')).json()) as {
      links: { label: string }[]
      pages: { slug: string }[]
      member: boolean
    }
    expect(table.member).toBe(false)
    expect(table.links.map(l => l.label)).toEqual(['Session zero form'])
    expect(table.pages.map(p => p.slug)).toEqual(['setting'])
    expect((await call('GET', '/api/v1/tables/campaign/hollowmere/pages/house-rules')).status).toBe(
      404
    )
  })

  it('shows the people in the campaign the members rows', async () => {
    await joinForming(env, 'hollowmere', '1001')
    const table = (await (
      await call('GET', '/api/v1/tables/campaign/hollowmere', await as('1001'))
    ).json()) as {
      links: { label: string; kind: string }[]
      pages: { slug: string }[]
      member: boolean
    }
    expect(table.member).toBe(true)
    expect(table.links.map(l => l.kind)).toEqual(['other', 'vtt'])
    expect(table.pages.map(p => p.slug)).toEqual(['house-rules', 'setting'])
    const page = (await (
      await call('GET', '/api/v1/tables/campaign/hollowmere/pages/house-rules', await as('1001'))
    ).json()) as {
      page: { body: string; updatedBy: { name: string } }
    }
    expect(page.page).toMatchObject({ body: 'No PvP.', updatedBy: { name: 'Rowan' } })
  })

  it("hides a hidden campaign's pages, even the public ones", async () => {
    await makeGm(env, '1003')
    await call('PUT', '/api/v1/tables/campaign/secret/pages/notes', await as('1003'), {
      title: 'Notes',
      body: '',
      visibility: 'public'
    })
    expect((await call('GET', '/api/v1/tables/campaign/secret')).status).toBe(404)
    expect((await call('GET', '/api/v1/tables/campaign/secret/pages/notes')).status).toBe(404)
  })

  it('is written only by whoever runs the campaign, with https links and tidy addresses', async () => {
    expect(
      (
        await call('PUT', '/api/v1/tables/campaign/hollowmere/pages/x', await as('1001'), {
          title: 'X',
          body: ''
        })
      ).status
    ).toBe(404)
    await makeGm(env, '1003')
    const boss = await as('1003')
    expect(
      (
        await call('POST', '/api/v1/tables/campaign/hollowmere/links', boss, {
          label: 'x',
          url: 'javascript:alert(1)'
        })
      ).status
    ).toBe(400)
    expect(
      (
        await call('PUT', '/api/v1/tables/campaign/hollowmere/pages/Bad Slug', boss, {
          title: 'X',
          body: ''
        })
      ).status
    ).toBe(400)
    expect(
      (
        await call('POST', '/api/v1/tables/campaign/nope/links', boss, {
          label: 'x',
          url: 'https://example.com'
        })
      ).status
    ).toBe(404)
    // Game days are retired: a table is a campaign.
    expect(
      (
        await call('PUT', '/api/v1/tables/game-day/nope/pages/notes', boss, {
          title: 'X',
          body: ''
        })
      ).status
    ).toBe(400)

    const { links } = (await (
      await call('GET', '/api/v1/tables/campaign/hollowmere', boss)
    ).json()) as { links: { id: string }[] }
    expect(
      (await call('DELETE', `/api/v1/tables/campaign/hollowmere/links/${links[0]!.id}`, boss, {}))
        .status
    ).toBe(200)
    expect(
      (await call('DELETE', '/api/v1/tables/campaign/hollowmere/pages/setting', boss, {})).status
    ).toBe(200)
    const actions = (await db(env).select().from(schema.auditLog).all()).map(a => a.action)
    expect(actions).toEqual(
      expect.arrayContaining(['link.add', 'link.remove', 'page.put', 'page.remove'])
    )
  })
})
