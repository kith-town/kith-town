import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { postWeeklyUsage } from '../src/obs/weekly-usage.ts'
import { testEnv } from './helpers.ts'
import { resetSettings } from './reset-settings.ts'

const realFetch = globalThis.fetch
let posts: { path: string; content: string }[] = []

const totals = (characters: number) => ({
  orrey: { cameBack: 1, campaigns: 5, played: 3, playedSalvageUnion: 2, playedDualityTown: 0 },
  'su-shared': { characters, cameBack: 73, campaigns: 24 },
  'dh-shared': { characters: 9, cameBack: 2, campaigns: 3 }
})

const withCopies = (files: Record<string, unknown>) =>
  testEnv({
    DB_COPIES: {
      list: async ({ prefix = '' }: R2ListOptions = {}) => ({
        objects: Object.keys(files)
          .filter(key => key.startsWith(prefix))
          .map(key => ({ key }))
      }),
      get: async (key: string) => ({ json: async () => files[key] })
    } as unknown as R2Bucket
  })

beforeEach(async () => {
  posts = []
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { content } = JSON.parse(String(init?.body))
    posts.push({ path: new URL(String(input)).pathname, content })
    return Response.json({ id: `m${posts.length}` })
  }) as typeof fetch
})
afterEach(async () => {
  globalThis.fetch = realFetch
  await resetSettings()
})

describe('the weekly usage post', () => {
  it('goes up once, with what moved since the week before', async () => {
    const copies = withCopies({
      '2026-12-21T0941Z/usage.json': totals(360),
      '2026-12-28T0941Z/manifest.json': {},
      '2026-12-28T0941Z/usage.json': totals(363)
    })
    await postWeeklyUsage(copies, new Date('2026-12-28T14:12:00Z'))
    await postWeeklyUsage(copies, new Date('2026-12-28T15:12:00Z'))
    expect(posts).toHaveLength(1)
    expect(posts[0]?.path).toContain(`/channels/${env.ALERTS_CHANNEL_ID}/messages`)
    expect(posts[0]?.content).toBe(`**Weekly usage numbers, to December 28**
**SalvageUnion.io**
- Characters finished: 363 (+3)
- People who came back: 73
- Campaigns with two or more people: 24
- Sessions played: 2
**Duality.town**
- Characters finished: 9
- People who came back: 2
- Campaigns with two or more people: 3
- Sessions played: 0
**Kith.town, with the game sites’ campaigns**
- People who came back: 1
- Campaigns with two or more people: 5
- Sessions played: 3
-# Came back: here in the last 30 days, a week or more after joining.`)
  })

  it('waits for a late copy, then says the numbers are missing, and posts them if they come', async () => {
    const files: Record<string, unknown> = { '2027-01-04T0941Z/manifest.json': {} }
    const copies = withCopies(files)
    await postWeeklyUsage(copies, new Date('2027-01-04T14:12:00Z'))
    expect(posts).toHaveLength(0)
    await postWeeklyUsage(copies, new Date('2027-01-04T20:12:00Z'))
    expect(posts[0]?.content).toContain('weren’t counted')
    files['2027-01-04T2030Z/usage.json'] = totals(363)
    await postWeeklyUsage(copies, new Date('2027-01-04T21:12:00Z'))
    expect(posts[1]?.content).toContain('Weekly usage numbers')
  })
})
