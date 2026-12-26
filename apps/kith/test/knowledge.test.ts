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
const LORE = { kind: 'lore', summary: '', pictureUrl: null }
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
    'wiki_pages',
    'attendance',
    'signups',
    'campaign_members',
    'sessions',
    'campaigns',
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
    .insert(schema.campaigns)
    .values([
      {
        id: 'hollowmere',
        name: 'Hollowmere',
        kind: 'run',
        capacity: 1,
        visibility: 'public'
      },
      { id: 'secret', name: 'Secret campaign', kind: 'run' }
    ])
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
    await call('POST', '/api/v1/homes/hollowmere/wiki', boss, {
      ...LORE,
      title: 'The setting',
      body: 'A fen town.',
      hidden: true
    })
    await call('POST', '/api/v1/homes/hollowmere/wiki', boss, {
      ...LORE,
      title: 'House rules',
      body: 'No PvP, says [[Rowan|the GM]].'
    })
  })

  const home = async (cookie?: string) =>
    (
      (await (await call('GET', '/api/v1/homes/hollowmere', cookie)).json()) as {
        home: {
          links: { id: string; label: string; kind: string }[]
          pages: { slug: string }[]
          member: boolean
        }
      }
    ).home

  it('shows a public reader only the public rows', async () => {
    const shown = await home()
    expect(shown.member).toBe(false)
    expect(shown.links.map(l => l.label)).toEqual(['Session zero form'])
    expect(shown.pages).toEqual([])
  })

  it('shows the people in the campaign the members rows', async () => {
    await joinForming(env, 'hollowmere', '1001')
    const shown = await home(await as('1001'))
    expect(shown.member).toBe(true)
    expect(shown.links.map(l => l.kind)).toEqual(['other', 'vtt'])
    expect(shown.pages.map(p => p.slug)).toEqual(['house-rules'])
  })

  it('is written only by whoever runs the campaign, with https links', async () => {
    expect(
      (
        await call('POST', '/api/v1/tables/campaign/hollowmere/links', await as('1001'), {
          label: 'x',
          url: 'https://example.com'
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
        await call('POST', '/api/v1/tables/campaign/nope/links', boss, {
          label: 'x',
          url: 'https://example.com'
        })
      ).status
    ).toBe(404)

    const { links } = await home(boss)
    expect(
      (await call('DELETE', `/api/v1/tables/campaign/hollowmere/links/${links[0]!.id}`, boss, {}))
        .status
    ).toBe(200)
    const actions = (await db(env).select().from(schema.auditLog).all()).map(a => a.action)
    expect(actions).toEqual(expect.arrayContaining(['link.add', 'link.remove']))
  })
})
