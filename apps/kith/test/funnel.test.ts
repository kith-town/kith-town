import { usersToWrite } from '../src/db/people-tables.ts'
import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { pruneFunnel, track } from '../src/obs/funnel.ts'
import { roleOutcome } from '../src/obs/role-alert.ts'
import { fakeDiscord } from './discord.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { bothIds } from './rows.ts'

/** The way in, said in the logs, and the admin told when a role can't be given. */
await fakeDiscord()
let dms: string[] = []

beforeEach(async () => {
  dms = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/users/@me/channels')) return Response.json({ id: 'dm-1009' })
    if (url.endsWith('/channels/dm-1009/messages')) {
      dms.push((JSON.parse(String(init?.body)) as { content: string }).content)
      return Response.json({ id: `m${dms.length}` })
    }
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch
  for (const t of [
    'funnel_events',
    'page_views',
    'server_requests',
    'publications',
    'users',
    'settings',
    'circle_settings'
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run()
  }
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await db(env)
    .insert(usersToWrite)
    .values({ ...bothIds('2001'), username: 'newcomer', globalName: 'Newcomer', feedToken: 't' })
})

describe('the funnel', () => {
  it('says each step as one line in the logs', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    track('signin.done', { userId: '2001' })
    expect(log).toHaveBeenCalledWith(
      JSON.stringify({ funnel: 'signin.done', userId: '2001', target: null, detail: null })
    )
    log.mockRestore()
  })

  it('forgets what was counted before, past 90 days', async () => {
    await env.DB.prepare(
      `INSERT INTO funnel_events (id, at, step) VALUES
        ('old', unixepoch() - 100 * 86400, 'signin.start'),
        ('new', unixepoch() - 10 * 86400, 'signin.start')`
    ).run()
    await env.DB.prepare(
      `INSERT INTO page_views (day, target, signed_in, n) VALUES
        (date('now', '-100 days'), 'front', 0, 1), (date('now', '-10 days'), 'front', 0, 1)`
    ).run()
    await pruneFunnel(env)
    const ids = await env.DB.prepare('SELECT id FROM funnel_events').all<{ id: string }>()
    expect(ids.results.map(row => row.id)).toEqual(['new'])
    const days = await env.DB.prepare('SELECT count(*) AS n FROM page_views').first<{ n: number }>()
    expect(days?.n).toBe(1)
  })

  it('DMs the admin once a day per campaign', async () => {
    await setSetting(env, SETTING_KEYS.adminUserId, '1009', FIRST_CIRCLE_ID)
    await roleOutcome(env, '2001', 'colossus', 'no-permission')
    await roleOutcome(env, '2001', 'colossus', 'no-permission')
    expect(dms).toHaveLength(1)
    expect(dms[0]).toContain('Manage Roles')
    await roleOutcome(env, '2001', 'colossus', 'no-role')
    expect(dms).toHaveLength(2)
  })

  it('tells the admin once about a missing permission, whichever campaign hit it', async () => {
    await setSetting(env, SETTING_KEYS.adminUserId, '1009', FIRST_CIRCLE_ID)
    await roleOutcome(env, '2001', 'colossus', 'no-permission')
    await roleOutcome(env, '2001', 'umbra', 'no-permission')
    expect(dms).toHaveLength(1)
  })

  it('says nothing about somebody simply not in the server yet, or a campaign with no role', async () => {
    await setSetting(env, SETTING_KEYS.adminUserId, '1009', FIRST_CIRCLE_ID)
    await roleOutcome(env, '2001', 'colossus', 'not-in-server')
    await roleOutcome(env, '2001', 'colossus', 'no-role-linked')
    expect(dms).toEqual([])
  })
})
