import { resetSettings } from './reset-settings.ts'
import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, getGlobalSetting, setGlobalSetting } from '../src/db/settings.ts'
import { clearTokenCache } from '../src/google/calendar.ts'
import { listCalendar, runSync } from '../src/google/sync.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { googleEnv, testKeyPem } from './google.ts'

/**
 * Asking Google what is on the calendar.
 *
 * Two things this file pins. The cursor is stored only when the last page
 * arrives, because storing one mid-pagination skips everything not yet read. And
 * the request carries none of the three parameters `syncToken` is incompatible
 * with — that incompatibility is why Kith owns a calendar at all, and a filter
 * creeping in here would take the whole argument with it.
 */

let urls: string[] = []
let replies: { status: number; body: unknown }[] = []

const pem = await testKeyPem()

const syncEnv = () => googleEnv(pem)

function reply(body: unknown, status = 200) {
  replies.push({ status, body })
}

function event(id: string) {
  return { id, summary: id, status: 'confirmed' }
}

beforeEach(async () => {
  urls = []
  replies = []
  clearTokenCache()
  await resetSettings()
  await env.DB.prepare('DELETE FROM jobs').run()

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.includes('oauth2.googleapis.com')) {
      return Response.json({ access_token: 'at', expires_in: 3600 })
    }
    urls.push(url)
    const next = replies.shift()
    if (!next) throw new Error(`no scripted reply for ${url}`)
    return new Response(JSON.stringify(next.body), {
      status: next.status,
      headers: { 'content-type': 'application/json' }
    })
  }) as typeof fetch
})

afterEach(() => {
  clearTokenCache()
})

describe('paging', () => {
  it('collects three pages into one list', async () => {
    reply({ items: [event('a')], nextPageToken: 'p2' })
    reply({ items: [event('b')], nextPageToken: 'p3' })
    reply({ items: [event('c')], nextSyncToken: 'cursor-final' })

    const listing = await listCalendar(syncEnv())

    expect(listing.events.map(e => e.id)).toEqual(['a', 'b', 'c'])
    expect(urls).toHaveLength(3)
  })

  it('stores only the cursor the last page carried', async () => {
    reply({ items: [], nextPageToken: 'p2' })
    reply({ items: [], nextSyncToken: 'cursor-final' })

    await listCalendar(syncEnv())

    // A cursor stored mid-pagination would skip everything on the pages not yet
    // read, and nothing would ever notice.
    expect(await getGlobalSetting(syncEnv(), SETTING_KEYS.googleSyncToken)).toBe('cursor-final')
  })

  it('sends the cursor it holds on the next run', async () => {
    await setGlobalSetting(syncEnv(), SETTING_KEYS.googleSyncToken, 'cursor-held')
    reply({ items: [], nextSyncToken: 'cursor-next' })

    await listCalendar(syncEnv())

    expect(urls[0]).toContain('syncToken=cursor-held')
  })

  it('lists fully and stores a cursor when it holds none', async () => {
    reply({ items: [event('a')], nextSyncToken: 'cursor-first' })

    const listing = await listCalendar(syncEnv())

    expect(urls[0]).not.toContain('syncToken=')
    expect(listing.full).toBe(true)
    expect(await getGlobalSetting(syncEnv(), SETTING_KEYS.googleSyncToken)).toBe('cursor-first')
  })
})

describe('the parameters it must never send', () => {
  it('carries no timeMin, no q and no privateExtendedProperty', async () => {
    reply({ items: [], nextSyncToken: 'cursor' })

    await listCalendar(syncEnv())

    // `syncToken` is incompatible with all three. That incompatibility is why
    // Kith owns a calendar rather than filtering somebody else's.
    expect(urls[0]).not.toContain('timeMin')
    expect(urls[0]).not.toContain('q=')
    expect(urls[0]).not.toContain('privateExtendedProperty')
  })

  it('asks for deleted events, or a deletion looks like nothing at all', async () => {
    reply({ items: [], nextSyncToken: 'cursor' })

    await listCalendar(syncEnv())

    expect(urls[0]).toContain('showDeleted=true')
  })

  it('lists Kith calendar and nothing else', async () => {
    reply({ items: [], nextSyncToken: 'cursor' })

    await listCalendar(syncEnv())

    expect(urls[0]).toContain('/calendars/kith%40group.calendar.google.com/events')
  })
})

describe('a cursor Google has expired', () => {
  it('clears it and re-lists from scratch in the same call', async () => {
    await setGlobalSetting(syncEnv(), SETTING_KEYS.googleSyncToken, 'stale')
    reply({ error: 'gone' }, 410)
    reply({ items: [event('a'), event('b')], nextSyncToken: 'cursor-fresh' })

    const listing = await listCalendar(syncEnv())

    // A sync that answered "410" and stopped would need a second push to
    // recover, and the push that would have caused one has already been
    // collapsed away by the minute key.
    expect(listing.events.map(e => e.id)).toEqual(['a', 'b'])
    expect(listing.full).toBe(true)
    expect(urls[1]).not.toContain('syncToken=')
    expect(await getGlobalSetting(syncEnv(), SETTING_KEYS.googleSyncToken)).toBe('cursor-fresh')
  })

  it('lets any other refusal through', async () => {
    reply({ error: 'no' }, 403)

    await expect(listCalendar(syncEnv())).rejects.toThrow(/403/)
  })
})

describe('the job', () => {
  it('drains without touching any other campaign', async () => {
    reply({ items: [event('a')], nextSyncToken: 'cursor' })
    await db(env)
      .insert(schema.jobs)
      .values({
        id: 'gcal.sync:1',
        kind: 'gcal.sync',
        payload: { minute: 1 },
        idempotencyKey: 'gcal.sync:1',
        runAt: 1
      })

    await drainJobs(syncEnv())

    const [job] = await db(env).select().from(schema.jobs).all()
    expect(job).toMatchObject({ state: 'done', lastError: null })
    // This PR knows how to ask and nothing about what the answer means.
    expect(await db(env).select().from(schema.sessions).all()).toEqual([])
    expect(await db(env).select().from(schema.calendarLinks).all()).toEqual([])
  })

  it('asks once per run', async () => {
    reply({ items: [], nextSyncToken: 'cursor' })

    await runSync(syncEnv())

    expect(urls).toHaveLength(1)
  })
})
