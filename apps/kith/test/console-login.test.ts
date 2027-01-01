import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import {
  SESSION_COOKIE,
  STATE_COOKIE,
  issueLoginToken,
  readCookie,
  readLoginToken
} from '../src/console/cookies.ts'
import { sessionFrom } from '../src/console/session.ts'
import { signedIn } from './sign-in.ts'
import { SCOPE } from '../src/console/oauth.ts'
import { deleteUserData } from '../src/privacy/delete.ts'
import { testEnv } from './helpers.ts'

/** The sign-in rows the kit keeps for this Discord id. */
const signIns = (discordId: string) =>
  env.DB.prepare(
    'SELECT count(*) AS n FROM sign_in_sessions JOIN sign_in_accounts USING (account_id) WHERE discord_id = ?'
  )
    .bind(discordId)
    .first<{ n: number }>()
    .then(row => row?.n)

/**
 * Discord is the only identity system, and this is the file where that could
 * quietly stop being true. The scope test is the important one: `identify` and
 * nothing else, because the cheapest way to guarantee roles never come from the
 * user's token is never to have asked for them.
 */
const app = createApp()

const NOW = new Date('2026-09-14T12:00:00Z')

let tokenResponse: (init?: RequestInit) => Response | Promise<Response>
let meResponse: (init?: RequestInit) => Response | Promise<Response>
let tokenRequests: { url: string; body: Record<string, string> }[] = []

const bindings = () => testEnv({ DISCORD_BOT_TOKEN: undefined })

/** The front door is public: `/console/login` starts OAuth for anybody. */
async function login(cookie?: string) {
  return get('/console/login', cookie)
}

function get(path: string, cookie?: string) {
  return app.fetch(
    new Request(`https://kith.test${path}`, {
      redirect: 'manual',
      ...(cookie ? { headers: { cookie } } : {})
    }),
    bindings()
  )
}

beforeEach(async () => {
  tokenRequests = []
  tokenResponse = () =>
    Response.json({ access_token: 'at-1', refresh_token: 'rt-1', expires_in: 604_800 })
  meResponse = () => Response.json({ id: '1001', username: 'ada', global_name: 'Ada' })

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.includes('/oauth2/token')) {
      tokenRequests.push({
        url,
        body: Object.fromEntries(new URLSearchParams(String(init?.body ?? '')))
      })
      return tokenResponse(init)
    }
    if (url.includes('/users/@me')) return meResponse(init)
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch

  await env.DB.prepare('DELETE FROM sign_in_sessions').run()
  await env.DB.prepare('DELETE FROM sign_in_accounts').run()
  await env.DB.prepare('DELETE FROM users').run()
})

describe('the authorize redirect', () => {
  it('asks for identify and nothing else', async () => {
    const response = await login()
    expect(response.status).toBe(302)

    const location = new URL(response.headers.get('location')!)
    expect(location.origin + location.pathname).toBe('https://discord.com/oauth2/authorize')
    expect(location.searchParams.get('scope')).toBe(SCOPE)
    expect(SCOPE).toBe('identify')
    // The invariant, checked the bluntest way there is.
    expect(response.headers.get('location')).not.toContain('guilds')
    expect(location.searchParams.get('response_type')).toBe('code')
    expect(location.searchParams.get('redirect_uri')).toBe('https://kith.test/console/callback')
  })

  it('mints a state and remembers it in a cookie of its own', async () => {
    const response = await login()
    const state = new URL(response.headers.get('location')!).searchParams.get('state')
    const cookie = response.headers.get('set-cookie') ?? ''

    expect(state).toMatch(/^[0-9a-f]{32}$/)
    expect(readCookie(cookie.split(';')[0], STATE_COOKIE)).toBe(state)
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('Secure')
    expect(cookie).toContain('SameSite=Lax')
  })

  it('mints a different state every time', async () => {
    const one = new URL((await login()).headers.get('location')!)
    const two = new URL((await login()).headers.get('location')!)
    expect(one.searchParams.get('state')).not.toBe(two.searchParams.get('state'))
  })
})

describe('the front door', () => {
  it('starts a login for anybody, with no link from Discord', async () => {
    // Public on purpose (src/console/link.ts). What protects a login is the
    // state check at the callback, which the tests above cover.
    const res = await get('/console/login')
    expect(res.status).toBe(302)
    expect(new URL(res.headers.get('location')!).hostname).toBe('discord.com')
    expect(readCookie(res.headers.get('set-cookie') ?? '', STATE_COOKIE)).toBeTruthy()
  })

  it('ignores a leftover token from an old /console link', async () => {
    expect((await get('/console/login?t=made-up')).status).toBe(302)
  })
})

describe('the callback', () => {
  it('refuses a state that does not match, without exchanging anything', async () => {
    const response = await get('/console/callback?code=c1&state=theirs', `${STATE_COOKIE}=ours`)

    expect(response.status).toBe(400)
    // The code is worth nothing until the state has checked out.
    expect(tokenRequests).toEqual([])
  })

  it('sends somebody who cancelled on Discord back to their page, to try another way', async () => {
    const response = await get(
      '/console/callback?error=access_denied&state=s1',
      `${STATE_COOKIE}=s1; kith_next=${encodeURIComponent('/campaigns/colossus?signup=in&for=campaign:colossus')}`
    )
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe(
      '/campaigns/colossus?signup=in&for=campaign%3Acolossus&signin=cancelled'
    )
    expect(response.headers.get('set-cookie') ?? '').not.toMatch(
      new RegExp(`${SESSION_COOKIE}=[^;]`)
    )
    expect(tokenRequests).toEqual([])
  })

  it("doesn't bounce anybody around on a cancel with somebody else's state", async () => {
    const response = await get(
      '/console/callback?error=access_denied&state=theirs',
      `${STATE_COOKIE}=ours`
    )
    expect(response.status).toBe(400)
  })

  it('refuses a callback with no state cookie at all', async () => {
    const response = await get('/console/callback?code=c1&state=theirs')
    expect(response.status).toBe(400)
    // Every error page says who to write to.
    expect(await response.text()).toContain('mailto:admin@kith.town')
    expect(tokenRequests).toEqual([])
  })

  it('exchanges the code, keeps no Discord token, and sets a session', async () => {
    const response = await get('/console/callback?code=c1&state=s1', `${STATE_COOKIE}=s1`)

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/inbox')
    expect(tokenRequests[0]?.body).toMatchObject({
      grant_type: 'authorization_code',
      code: 'c1',
      client_id: 'app-1',
      client_secret: 'shh',
      redirect_uri: 'https://kith.test/console/callback'
    })
    // No PKCE: Kith is a confidential client and Discord's acceptance of a
    // verifier is undocumented.
    expect(tokenRequests[0]?.body).not.toHaveProperty('code_verifier')

    // A kit session, and no Discord token kept to act as them later.
    expect(await signIns('1001')).toBe(1)
    // The names are a cache, refreshed by every sighting.
    expect(await db(env).select().from(schema.users).get()).toMatchObject({
      discordId: '1001',
      globalName: 'Ada'
    })

    const cookies = response.headers.getSetCookie()
    const session = cookies.find(line => line.startsWith(`${SESSION_COOKIE}=`))
    expect(session).toContain('HttpOnly')
    expect(session).toContain('Secure')
    expect(session).toContain('SameSite=Lax')
    expect(session).toContain('Path=/')
  })

  it('says so plainly when Discord refuses the exchange', async () => {
    tokenResponse = () => new Response('nope', { status: 401 })
    const response = await get('/console/callback?code=c1&state=s1', `${STATE_COOKIE}=s1`)

    expect(response.status).toBe(502)
    expect(await signIns('1001')).toBe(0)
  })

  it('says so, rather than waiting on, when Discord never answers', async () => {
    const signal = AbortSignal.timeout.bind(AbortSignal)
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => signal(5))
    const silent = (init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
      })
    try {
      meResponse = silent
      const atMe = await get('/console/callback?code=c1&state=s1', `${STATE_COOKIE}=s1`)
      expect(atMe.status).toBe(502)
      tokenResponse = silent
      const atToken = await get('/console/callback?code=c1&state=s1', `${STATE_COOKIE}=s1`)
      expect(atToken.status).toBe(502)
    } finally {
      timeout.mockRestore()
    }
  })
})

function postLink(token: string, origin = 'https://kith.test') {
  return app.fetch(
    new Request('https://kith.test/console/login/discord', {
      method: 'POST',
      redirect: 'manual',
      headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ t: token })
    }),
    bindings()
  )
}

describe('signing in from Discord', () => {
  it('a /console token signs in whoever opens it, for ten minutes', async () => {
    const e = bindings()
    const token = await issueLoginToken(e, '1001', NOW)
    expect(await readLoginToken(e, token, NOW)).toBe('1001')
    expect(await readLoginToken(e, token, new Date(NOW.getTime() + 11 * 60_000))).toBeUndefined()
    expect(await readLoginToken(e, token.replace('1001', '1002'), NOW)).toBeUndefined()
  })

  it('is never mistaken for a session', async () => {
    const e = bindings()
    await env.DB.prepare(
      "INSERT INTO users (person_id, discord_user_id, username, feed_token) VALUES ('1001', '1001', 'ada', 'ft-1001')"
    ).run()
    const token = await issueLoginToken(e, '1001', new Date())
    expect(await sessionFrom(e, `${SESSION_COOKIE}=${token}`, new Date())).toBeUndefined()
  })

  it('the link names the account, and signs in only when pressed', async () => {
    const e = bindings()
    await env.DB.prepare(
      "INSERT INTO users (person_id, discord_user_id, username, global_name, feed_token, created_at) VALUES ('1001', '1001', 'ada', 'Ada <L>', 'ft-1001', unixepoch() - 60)"
    ).run()
    const token = await issueLoginToken(e, '1001', new Date())

    const page = await get(`/console/login/discord?t=${encodeURIComponent(token)}&next=/campaigns`)
    expect(page.status).toBe(200)
    expect(page.headers.get('set-cookie')).toBeNull()
    const html = await page.text()
    expect(html).toContain('Ada &#60;L&#62;')
    expect(html).toContain('method="post"')
    expect(html).toContain('name="next" value="/campaigns"')
    expect(html).not.toContain('no-referrer')

    const response = await postLink(token)
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe('/')

    const cookie = response.headers.get('set-cookie')!.split(';')[0]!
    expect(readCookie(cookie, SESSION_COOKIE)).toMatch(/^[0-9a-f]{64}$/)
    expect(await sessionFrom(e, cookie, new Date())).toEqual({ userId: '1001' })

    // Deleting your data signs you out everywhere, link or not, and a row made
    // again later by a click in Discord does not bring an older session back.
    await deleteUserData(e, '1001')
    expect(await sessionFrom(e, cookie, new Date())).toBeUndefined()
    await env.DB.prepare(
      "INSERT INTO users (person_id, discord_user_id, username, feed_token, created_at) VALUES ('1001', '1001', 'ada', 'ft-2', unixepoch() + 5)"
    ).run()
    expect(await sessionFrom(e, cookie, new Date())).toBeUndefined()
  })

  it('signs nobody in from a link still good after Delete permanently', async () => {
    await env.DB.prepare(
      "INSERT INTO users (person_id, discord_user_id, username, feed_token, created_at) VALUES ('1001', '1001', 'ada', 'ft-1001', unixepoch() - 60)"
    ).run()
    const token = await issueLoginToken(bindings(), '1001', new Date())
    await deleteUserData(bindings(), '1001')
    const response = await postLink(token)
    expect(response.status).toBe(400)
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(await signIns('1001')).toBe(0)
  })

  it('refuses a press posted from another site', async () => {
    const token = await issueLoginToken(bindings(), '1001', new Date())
    const response = await postLink(token, 'https://evil.example')
    expect(response.status).toBe(403)
    expect(response.headers.get('set-cookie')).toBeNull()
  })

  it('refuses a link that has run out, and sets nothing', async () => {
    const token = await issueLoginToken(bindings(), '1001', new Date(Date.now() - 11 * 60_000))
    expect((await get(`/console/login/discord?t=${encodeURIComponent(token)}`)).status).toBe(400)
    const response = await postLink(token)
    expect(response.status).toBe(400)
    expect(response.headers.get('set-cookie')).toBeNull()
  })
})

describe('staying signed in', () => {
  beforeEach(async () => {
    await env.DB.prepare(
      "INSERT INTO users (person_id, discord_user_id, username, feed_token, created_at) VALUES ('1001', '1001', 'ada', 'ft-1001', unixepoch() - 30 * 86400)"
    ).run()
  })

  it('renews a kit session in its second half, even on an asset page', async () => {
    const e = bindings()
    const token = await signedIn(e, '1001')
    await env.DB.prepare('UPDATE sign_in_sessions SET expires_at = ?')
      .bind(Date.now() + 86_400_000)
      .run()
    const assets = {
      // Response.redirect's headers are immutable, as ASSETS.fetch's are.
      fetch: async () => Response.redirect('https://kith.test/elsewhere', 302)
    }
    const response = await app.fetch(
      new Request('https://kith.test/some/page', {
        headers: { cookie: `${SESSION_COOKIE}=${token}` }
      }),
      { ...bindings(), ASSETS: assets }
    )
    expect(response.status).toBe(302)
    const set = response.headers.get('set-cookie') ?? ''
    expect(readCookie(set.split(';')[0], SESSION_COOKIE)).toBe(token)
  })

  it('never renews a session whose person Kith no longer holds', async () => {
    const token = await signedIn(bindings(), '1001')
    await env.DB.prepare('UPDATE sign_in_sessions SET expires_at = ?')
      .bind(Date.now() + 86_400_000)
      .run()
    await env.DB.prepare('DELETE FROM users').run()
    const response = await get('/healthz', `${SESSION_COOKIE}=${token}`)
    expect(response.headers.get('set-cookie')).toBeNull()
  })

  it('never renews over a sign-out', async () => {
    const token = await signedIn(bindings(), '1001')
    const response = await app.fetch(
      new Request('https://kith.test/console/logout', {
        method: 'POST',
        redirect: 'manual',
        headers: { cookie: `${SESSION_COOKIE}=${token}` }
      }),
      bindings()
    )
    const set = response.headers.get('set-cookie') ?? ''
    expect(set).toContain('Max-Age=0')
    expect(set.match(new RegExp(`${SESSION_COOKIE}=`, 'g'))).toHaveLength(1)
    expect(await signIns('1001')).toBe(0)
    const after = await get('/healthz', `${SESSION_COOKIE}=${token}`)
    expect(after.headers.get('set-cookie')).toBeNull()
  })
})
