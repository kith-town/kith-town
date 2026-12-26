import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { tellMissingCopy } from '../src/obs/copies-alert.ts'
import { testEnv } from './helpers.ts'
import { resetSettings } from './reset-settings.ts'

const NOW = new Date('2026-12-26T14:07:00Z')
const realFetch = globalThis.fetch
let posts: string[] = []

const withCopies = (...keys: string[]) =>
  testEnv({
    DB_COPIES: {
      list: async ({ prefix = '' }: R2ListOptions = {}) => ({
        objects: keys.filter(key => key.startsWith(prefix)).map(key => ({ key }))
      })
    } as unknown as R2Bucket
  })

beforeEach(async () => {
  posts = []
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    posts.push(new URL(String(input)).pathname)
    return Response.json({ id: `m${posts.length}` })
  }) as typeof fetch
})
afterEach(async () => {
  globalThis.fetch = realFetch
  await resetSettings()
})

describe('the nightly database copies', () => {
  it('says nothing when last night’s is there and restored', async () => {
    const night = '2026-12-26T0941Z'
    await tellMissingCopy(withCopies(`${night}/manifest.json`, `${night}/restored-1.json`), NOW)
    expect(posts).toEqual([])
  })

  it('says when last night’s didn’t restore', async () => {
    // Another day: one alert a day at most, and the next test wants its own.
    const later = new Date('2026-12-28T14:07:00Z')
    await tellMissingCopy(
      withCopies(
        '2026-12-28T0200Z/manifest.json',
        '2026-12-28T0200Z/restored-1.json',
        '2026-12-28T0941Z/manifest.json'
      ),
      later
    )
    expect(posts).toHaveLength(1)
  })

  it('says once in #alerts that a night is missing or unfinished', async () => {
    const copies = withCopies('2026-12-25T0941Z/manifest.json', '2026-12-26T0941Z/orrey.sql.gz')
    await tellMissingCopy(copies, NOW)
    await tellMissingCopy(copies, NOW)
    expect(posts).toHaveLength(1)
    expect(posts[0]).toContain(`/channels/${env.ALERTS_CHANNEL_ID}/messages`)
  })
})
