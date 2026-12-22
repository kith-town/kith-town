/** Sign-in, over the site's real migrations in memory. */
import { describe, expect, test } from 'bun:test'
import { seedAccounts, testDatabase } from 'kithtown/worker/d1/testing'
import { authOf, type SiteEnv } from '../src/worker/auth'

const MIGRATIONS = new URL('../migrations', import.meta.url).pathname
const SITE = 'https://{{domain}}'

function site(secrets: Partial<SiteEnv> = {}) {
  const db = testDatabase({ migrations: MIGRATIONS })
  const env = { SHARED: db, ...secrets } as unknown as SiteEnv
  return { db, ask: (path: string) => authOf(env).handle(new Request(SITE + path)) }
}

describe('sign-in', () => {
  test('sign-in is off until the Discord client is set, then goes to Discord', async () => {
    expect((await site().ask('/auth/sign-in/'))?.status).toBe(503)
    const { ask } = site({ DISCORD_CLIENT_ID: '1', DISCORD_CLIENT_SECRET: 's' })
    const res = await ask('/auth/sign-in/')
    expect(new URL(res?.headers.get('location') ?? '').host).toBe('discord.com')
  })

  test('nobody is signed in without a session', async () => {
    expect((await site().ask('/auth/session/'))?.status).toBe(401)
  })

  test('the migrations hold the tables sign-in keeps', async () => {
    const { db } = site()
    seedAccounts(db, { accountId: 'a', discordId: '1', name: 'Ada' })
    expect(await db.first<{ name: string }>('select name from accounts')).toEqual({ name: 'Ada' })
  })
})
