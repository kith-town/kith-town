import { usersToWrite } from '../src/db/people-tables.ts'
import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SESSION_COOKIE } from '../src/console/cookies.ts'
import { db, schema } from '../src/db/index.ts'
import type { Env } from '../src/env.ts'
import { createApp } from '../src/http/app.ts'
import { siteAccounts } from '../src/sites/index.ts'
import { signedIn } from './sign-in.ts'
import { bothIds } from './rows.ts'

/**
 * The Account page's list of game site accounts (`siteAccounts`,
 * `/console/me/sites`): each site asked by its binding, and one that is
 * away, slow or answers nonsense shown as unreachable, never as "no account".
 */

const ME = '111111111111111111'
const MAIL = '0b6c8f0e-6f1e-4c39-9d0a-5a4f1c2b3d4e'

function site(answer: (input: { accountId?: string; discordId?: string }) => Promise<unknown>) {
  return { account: answer } as never
}

function withSites(sites: Partial<Pick<Env, 'SALVAGEUNION' | 'DUALITY_TOWN'>>): Env {
  return {
    ...env,
    CONSOLE_SESSION_SECRET: 'a-secret',
    SALVAGEUNION: undefined,
    DUALITY_TOWN: undefined,
    ...sites
  } as Env
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('siteAccounts', () => {
  it('lists each site with whether the person has an account there', async () => {
    const asked: unknown[] = []
    const sites = withSites({
      SALVAGEUNION: site(async input => {
        asked.push(input)
        return { held: true, url: 'https://salvageunion.io/build/settings' }
      }),
      DUALITY_TOWN: site(async () => ({ held: false, url: 'https://duality.town/account/' }))
    })
    expect(await siteAccounts(sites, ME)).toEqual([
      {
        site: 'salvageunion',
        name: 'SalvageUnion.io',
        held: true,
        url: 'https://salvageunion.io/build/settings'
      },
      {
        site: 'duality-town',
        name: 'Duality.town',
        held: false,
        url: 'https://duality.town/account/'
      }
    ])
    expect(asked).toEqual([{ discordId: ME }])
  })

  it('asks by the person’s permanent id, with the Discord they attached', async () => {
    await db(env).delete(schema.signInAccounts)
    // Born by email, then attached Discord here.
    await db(env).insert(schema.signInAccounts).values({
      accountId: MAIL,
      discordId: null,
      linkedDiscordId: ME,
      createdAt: 0,
      updatedAt: 0
    })
    const asked: unknown[] = []
    const sites = withSites({
      SALVAGEUNION: site(async input => {
        asked.push(input)
        return { held: true, url: 'https://salvageunion.io/build/settings' }
      })
    })
    await siteAccounts(sites, ME)
    await siteAccounts(sites, MAIL)
    expect(asked).toEqual([{ accountId: MAIL, attachedDiscord: ME }, { accountId: MAIL }])
    // Beside an account born with that Discord too: Discord sign-in still lands on the one
    // that attached it, so that is the one named.
    await db(env)
      .insert(schema.signInAccounts)
      .values({ accountId: 'by-discord', discordId: ME, createdAt: 1, updatedAt: 1 })
    await siteAccounts(sites, ME)
    expect(asked.at(-1)).toEqual({
      accountId: MAIL,
      attachedDiscord: ME
    })
    await db(env).delete(schema.signInAccounts)
  })

  it('says a site unbound, failing or answering nonsense could not be reached', async () => {
    const sites = withSites({
      SALVAGEUNION: site(async () => {
        throw new Error('not_kith')
      }),
      DUALITY_TOWN: site(async () => ({ held: true, url: 'javascript:alert(1)' }))
    })
    expect(await siteAccounts(sites, ME)).toEqual([
      { site: 'salvageunion', name: 'SalvageUnion.io', unreachable: true },
      { site: 'duality-town', name: 'Duality.town', unreachable: true }
    ])
    expect(await siteAccounts(withSites({}), ME)).toEqual([
      { site: 'salvageunion', name: 'SalvageUnion.io', unreachable: true },
      { site: 'duality-town', name: 'Duality.town', unreachable: true }
    ])
  })
})

describe('/console/me/sites', () => {
  const app = createApp()

  it('answers the signed-in person’s own, and nobody’s signed out', async () => {
    const sites = withSites({
      SALVAGEUNION: site(async ({ discordId }) => ({
        held: discordId === ME,
        url: 'https://salvageunion.io/build/settings'
      }))
    })
    const out = await app.fetch(new Request('https://kith.test/console/me/sites'), sites)
    expect(out.status).toBe(401)
    await db(env)
      .insert(usersToWrite)
      .values({ ...bothIds(ME), username: 'me', feedToken: 'feed-token' })
      .onConflictDoNothing()
    const cookie = `${SESSION_COOKIE}=${await signedIn(sites, ME, new Date())}`
    const res = await app.fetch(
      new Request('https://kith.test/console/me/sites', { headers: { cookie } }),
      sites
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as { sites: { site: string; held?: boolean }[] }
    expect(body.sites[0]).toMatchObject({ site: 'salvageunion', held: true })
  })
})
