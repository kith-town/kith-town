import { signedIn } from './sign-in.ts'
import { resetSettings } from './reset-settings.ts'
import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { createApp } from '../src/http/app.ts'
import { SESSION_COOKIE } from '../src/console/cookies.ts'
import { SIGN_IN_TABLES, endSession, sessionFrom } from '../src/console/session.ts'
import { issueLoginToken } from '../src/console/cookies.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { makeGm } from './gm.ts'
import { testEnv } from './helpers.ts'
import { addPerson } from './rows.ts'

const RUNNERS_ONLY = `/api/v1/circles/${FIRST_CIRCLE_ID}/settings`

/**
 * Who may run a circle, read the way the dashboard reads it, and the session
 * behind sign-in. A circle is run by its GM, read fresh from Kith's own rows,
 * so nothing a person holds is ever consulted about what they may do. A
 * circle's settings are only its GM's, so they stand in for every page that is.
 */
const app = createApp()
const NOW = new Date('2026-09-14T12:00:00Z')

let calls: { url: string; auth: string | null; body?: Record<string, string> }[] = []
let memberResponse: () => Response
let tokenResponse: () => Response

/**
 * Minted against the real clock, never the fixed `NOW` above.
 *
 * The gate checks a cookie's expiry against the clock it is actually running
 * on, so a cookie minted at a date written into this file is valid for the seven
 * days after it and then fails for ever, on a change to nothing. The tests below
 * that pass `NOW` to `sessionFrom` are unaffected: a cookie minted now is
 * unexpired at any date those tests name.
 */
async function cookieFor(userId: string): Promise<string> {
  return `${SESSION_COOKIE}=${await signedIn(testEnv(), userId, new Date())}`
}

function api(path: string, cookie?: string) {
  return app.fetch(
    new Request(`https://kith.test${path}`, cookie ? { headers: { cookie } } : {}),
    testEnv()
  )
}

beforeEach(async () => {
  calls = []
  memberResponse = () => Response.json({ roles: [], user: { id: '1001' } })
  tokenResponse = () =>
    Response.json({ access_token: 'at-new', refresh_token: 'rt-new', expires_in: 604_800 })

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const headers = new Headers(init?.headers)
    calls.push({ url, auth: headers.get('authorization') })

    if (url.includes('/oauth2/token')) {
      calls[calls.length - 1]!.body = Object.fromEntries(
        new URLSearchParams(String(init?.body ?? ''))
      )
      return tokenResponse()
    }
    if (url.includes('/members/')) return memberResponse()
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch

  await env.DB.prepare('DELETE FROM sign_in_sessions').run()
  await env.DB.prepare('DELETE FROM sign_in_accounts').run()
  await env.DB.prepare('DELETE FROM users').run()
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
})

describe('who may run the circle', () => {
  it('turns away somebody with no cookie at all, asking Discord nothing', async () => {
    expect((await api(RUNNERS_ONLY)).status).toBe(401)
    expect(calls).toEqual([])
  })

  it("lets the circle's GM through, and asks Discord nothing", async () => {
    await addPerson('1001')
    await makeGm(env, '1001')

    expect((await api(RUNNERS_ONLY, await cookieFor('1001'))).status).toBe(200)
    expect(calls.some(call => call.url.includes('/members/'))).toBe(false)
  })

  it("answers anybody else as though the page weren't there, whatever role Discord would show", async () => {
    await addPerson('1001')
    await addPerson('1002')
    await makeGm(env, '1001')
    // A retired organiser row grants nothing.
    await db(env)
      .insert(schema.circleOrganisers)
      .values({ circleId: FIRST_CIRCLE_ID, userId: '1002' })

    expect((await api(RUNNERS_ONLY, await cookieFor('1002'))).status).toBe(404)
  })

  it('fails closed when the circle has no GM', async () => {
    await addPerson('1001')
    await makeGm(env, null)

    // Nobody running it is wrong in a way somebody notices at once.
    // Everybody running it is wrong in a way nobody notices until it matters.
    expect((await api(RUNNERS_ONLY, await cookieFor('1001'))).status).toBe(404)
  })

  it('reads who runs it again on the next request', async () => {
    await addPerson('1001')
    await makeGm(env, '1001')
    const cookie = await cookieFor('1001')

    expect((await api(RUNNERS_ONLY, cookie)).status).toBe(200)
    await makeGm(env, null)

    // Nothing is cached and nothing is in the cookie, so stepping down is a
    // permission gone now rather than at the next login.
    expect((await api(RUNNERS_ONLY, cookie)).status).toBe(404)
  })
})

describe('the session', () => {
  const count = async (table: string) =>
    (await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>())?.n

  it('reads a kit session without asking Discord anything', async () => {
    await addPerson('1001')
    expect(await sessionFrom(testEnv(), await cookieFor('1001'), new Date())).toEqual({
      userId: '1001'
    })
    expect(calls).toEqual([])
  })

  it('no longer reads a signed cookie from before the kit', async () => {
    await addPerson('1001')
    // The old shape: `userId.expiresAt.signature`. Kith no longer reads it.
    const old = `${SESSION_COOKIE}=1001.4102444800.${'ab'.repeat(32)}`
    expect(await sessionFrom(testEnv(), old, new Date())).toBeUndefined()
    const res = await api('/healthz', old)
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(await count(SIGN_IN_TABLES.sessions)).toBe(0)
    expect((await api('/api/v1/me', old)).status).toBe(401)
  })

  it('renews a kit session in its second half, and leaves a fresh one alone', async () => {
    await addPerson('1001')
    const fresh = await cookieFor('1001')
    expect((await api('/api/v1/me', fresh)).headers.get('set-cookie')).toBeNull()
    await env.DB.prepare(`UPDATE ${SIGN_IN_TABLES.sessions} SET expires_at = ?`)
      .bind(Date.now() + 86_400_000)
      .run()
    expect((await api('/api/v1/me', fresh)).headers.get('set-cookie')).toContain(
      fresh.slice(fresh.indexOf('=') + 1)
    )
  })

  it('signing out ends the session', async () => {
    await addPerson('1001')
    const cookie = await cookieFor('1001')
    expect(await count(SIGN_IN_TABLES.sessions)).toBe(1)
    await endSession(testEnv(), cookie)
    expect(await count(SIGN_IN_TABLES.sessions)).toBe(0)
    expect(await sessionFrom(testEnv(), cookie, new Date())).toBeUndefined()
  })

  it('signing in again ends the session the browser held', async () => {
    await addPerson('1001')
    const before = await cookieFor('1001')
    const token = await issueLoginToken(testEnv(), '1001', new Date())
    const res = await app.fetch(
      new Request('https://kith.test/console/login/discord', {
        method: 'POST',
        headers: {
          cookie: before,
          origin: 'https://kith.test',
          'content-type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({ t: token })
      }),
      testEnv()
    )
    expect(res.status).toBe(303)
    expect(await sessionFrom(testEnv(), before, new Date())).toBeUndefined()
    expect(await count(SIGN_IN_TABLES.sessions)).toBe(1)
  })

  it('signing out ends the kit session, not only the cookie', async () => {
    await addPerson('1001')
    const cookie = await cookieFor('1001')
    const res = await app.fetch(
      new Request('https://kith.test/console/logout', { method: 'POST', headers: { cookie } }),
      testEnv()
    )
    expect(res.status).toBe(302)
    expect(await sessionFrom(testEnv(), cookie, new Date())).toBeUndefined()
  })
})
