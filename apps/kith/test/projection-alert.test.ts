import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { seedStatements } from '../src/db/seed-sql.ts'
import type { Env, OutboxMessage } from '../src/env.ts'
import { handleQueueBatch, MAX_RETRIES } from '../src/queue/consumer.ts'
import { fakeDiscord } from './discord.ts'

/** A projection that runs out of retries is said out loud, not left in a queue nobody reads. */
await fakeDiscord()
const [wrangler] = Object.values(
  import.meta.glob('../wrangler.jsonc', { query: '?raw', import: 'default', eager: true })
) as string[]
const realFetch = globalThis.fetch
let dms: string[] = []

const SESSION_ID = 'age-of-umbra-s12'
const startsAt = Math.floor(Date.now() / 1000) + 7 * 86_400

/** One message on its nth try. Google has no credentials here, and Discord refuses. */
async function fail(kind: OutboxMessage['kind'], attempts: number) {
  const message = {
    id: 'm',
    timestamp: new Date(),
    body: { kind, sessionId: SESSION_ID },
    attempts,
    ack: vi.fn(),
    retry: vi.fn()
  }
  const batch = { queue: 'kith-outbox', messages: [message] }
  await handleQueueBatch(
    batch as unknown as MessageBatch<OutboxMessage>,
    env as Env,
    {} as ExecutionContext
  )
  expect(message.retry).toHaveBeenCalledOnce()
}

beforeEach(async () => {
  dms = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/users/@me/channels')) return Response.json({ id: 'dm-1009' })
    if (url.endsWith('/channels/dm-1009/messages')) {
      dms.push((JSON.parse(String(init?.body)) as { content: string }).content)
      return Response.json({ id: `m${dms.length}` })
    }
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch
  for (const t of ['publications', 'calendar_links', 'jobs', 'sessions', 'campaigns']) {
    await env.DB.prepare(`DELETE FROM ${t}`).run()
  }
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await setSetting(env, SETTING_KEYS.adminUserId, '1009', FIRST_CIRCLE_ID)
  const campaign = {
    name: 'Age of Umbra',
    kind: 'run',
    discordChannelId: '100',
    discordRoleId: '200'
  } as const
  const session = { number: 12, startsAt, endsAt: startsAt + 4 * 3600, location: 'The Wreck' }
  for (const statement of seedStatements(campaign, session)) await env.DB.prepare(statement).run()
})

afterEach(() => {
  globalThis.fetch = realFetch
  vi.restoreAllMocks()
})

describe('a projection on its last try', () => {
  it('counts the retries wrangler.jsonc gives it', () => {
    expect(wrangler).toContain(`"max_retries": ${MAX_RETRIES},`)
  })

  it('tells the admin of a failed Google update on the last try, and once a day at most', async () => {
    await fail('gcal.upsert', MAX_RETRIES)
    expect(dms).toEqual([])
    await fail('gcal.upsert', MAX_RETRIES + 1)
    await fail('gcal.upsert', MAX_RETRIES + 1)
    expect(dms).toHaveLength(1)
    expect(dms[0]).toContain('Age of Umbra')
  })

  it('says nothing about a test game, which was never on the calendar', async () => {
    await env.DB.prepare('UPDATE campaigns SET staging = 1').run()
    await fail('gcal.delete', MAX_RETRIES + 1)
    expect(dms).toEqual([])
  })

  it('leaves a Discord one to the log, as the hourly reconcile asks again', async () => {
    await fail('discord.event.upsert', MAX_RETRIES + 1)
    expect(dms).toEqual([])
  })
})
