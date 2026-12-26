import { env } from 'cloudflare:test'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Env } from '../src/env.ts'
import {
  DiscordError,
  createScheduledEvent,
  discordFetch,
  openDm,
  postMessage
} from '../src/discord/rest.ts'
import type { DiscordId } from '../src/people.ts'
import stagingSql from '../staging.sql?raw'

/** Staging as it must never be, holding the live token: even so, it is not sent. */
const staging = {
  ...env,
  ENVIRONMENT: 'staging',
  DISCORD_BOT_TOKEN: 'live-token',
  DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/1/secret'
} as unknown as Env

function calls() {
  const seen: { url: string; headers: Headers; body: { content?: string; username?: string } }[] =
    []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    seen.push({ url, headers: new Headers(init.headers), body: JSON.parse(String(init.body)) })
    return Response.json({ id: '77' })
  })
  return seen
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Discord on staging', () => {
  test('a post, a DM and an event all go to the one webhook, without the token', async () => {
    const seen = calls()
    expect((await postMessage(staging, '123', { content: 'Hi' })).id).toBe('77')
    const dm = await openDm(staging, '456' as DiscordId)
    await postMessage(staging, dm.id, { content: 'You' })
    expect((await createScheduledEvent(staging, '9', { name: 'Session 1' })).id).toBe('77')
    expect(seen).toHaveLength(3)
    for (const call of seen) {
      expect(call.url).toMatch(/^https:\/\/discord\.com\/api\/webhooks\/1\/secret\?/)
      expect(call.headers.get('Authorization')).toBeNull()
    }
    expect(seen.map(c => c.body.username)).toEqual([
      'Kith.town staging: channel 123',
      'Kith.town staging: DM to 456',
      'Kith.town staging: not a message'
    ])
    expect(seen[2]?.body.content).toContain('POST /guilds/9/scheduled-events')
  })

  test('a read asks Discord nothing', async () => {
    const seen = calls()
    expect(await discordFetch(staging, '/guilds/9/scheduled-events')).toEqual([])
    expect(await discordFetch(staging, '/guilds/9/members/5')).toEqual({
      roles: [],
      user: { id: '5' }
    })
    expect(seen).toEqual([])
  })

  test('with no webhook it refuses, and still never uses the token', async () => {
    const seen = calls()
    const { DISCORD_WEBHOOK_URL: _, ...unset } = staging
    await expect(postMessage(unset, '123', { content: 'Hi' })).rejects.toThrow(DiscordError)
    expect(seen).toEqual([])
  })

  test('staging.sql connects every circle and campaign, and can run twice', async () => {
    // A blank line parts its statements.
    const statements = stagingSql
      .replace(/^--.*\n/gm, '')
      .split(/\n{2,}/)
      .map(s => s.trim())
      .filter(Boolean)
    expect(statements).toHaveLength(5)
    for (const sql of [...statements, ...statements]) await env.DB.prepare(sql).run()
    await env.DB.prepare(
      "INSERT INTO circles (id, name, slug) VALUES ('c1', 'One', 'one'), ('c2', 'Two', 'two')"
    ).run()
    await env.DB.prepare(
      "INSERT INTO campaigns (id, circle_id, name, kind) VALUES ('k1', 'c1', 'K', 'run')"
    ).run()
    await env.DB.prepare("UPDATE campaigns SET discord_channel_id = NULL WHERE id = 'k1'").run()
    const { results } = await env.DB.prepare('SELECT guild_id FROM circles').all<{
      guild_id: string
    }>()
    expect(results.length).toBeGreaterThanOrEqual(2)
    for (const row of results) expect(row.guild_id).toMatch(/^\d{17}$/)
    const campaign = await env.DB.prepare(
      "SELECT discord_channel_id AS id FROM campaigns WHERE id = 'k1'"
    ).first<{ id: string }>()
    expect(campaign?.id).toMatch(/^\d{17}$/)
    const set = await env.DB.prepare(
      "SELECT count(*) AS n FROM circle_settings WHERE circle_id = 'c1' AND key LIKE 'discord.%'"
    ).first<{ n: number }>()
    expect(set?.n).toBe(3)
    // No two circles share a channel: Kith refuses one another circle's settings hold.
    const ids = await env.DB.prepare(
      "SELECT count(*) AS n, count(DISTINCT value) AS d FROM circle_settings WHERE key LIKE 'discord.%'"
    ).first<{ n: number; d: number }>()
    expect(ids?.d).toBe(ids?.n)
    // A game site's own circle is found by having no server (src/sites/campaigns.ts).
    await env.DB.prepare(
      "INSERT INTO circles (id, name, slug) VALUES ('t1', 'My campaigns', 'tables-abc123')"
    ).run()
    await env.DB.prepare(
      "INSERT INTO campaigns (id, circle_id, name, kind) VALUES ('k2', 't1', 'K', 'run')"
    ).run()
    expect(
      await env.DB.prepare(
        "SELECT guild_id AS guild, discord_channel_id AS channel FROM circles JOIN campaigns ON circle_id = circles.id WHERE circles.id = 't1'"
      ).first()
    ).toEqual({ guild: null, channel: null })
  })
})
