import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { AuthConfig, SessionAnswer } from '../src/auth'
import { AUTH_PATHS, createAuth } from '../src/auth'
import {
  GOOGLE_SIGN_IN_SQL,
  LINKED_DISCORD_SQL,
  PASSWORD_SIGN_IN_SQL,
  SIGN_IN_SQL
} from '../src/d1'
import { testDatabase } from '../src/d1/testing'
import { shortLimits, silent } from './short-limits'
import { openLink } from '../src/auth/password'

const ORIGIN = 'https://site.example'
let discordUser: Record<string, unknown>
let googleClaims: Record<string, unknown>
let tokenCalls: string[]

const b64 = (value: unknown): string =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

beforeEach(() => {
  tokenCalls = []
  discordUser = { id: '80351110224678912', username: 'wren', global_name: 'Wren', avatar: null }
  googleClaims = {
    iss: 'https://accounts.google.com',
    aud: 'g-client',
    sub: '1098765432109876543',
    email: 'Wren@Example.com',
    email_verified: true,
    name: 'Wren G',
    picture: 'https://lh3.googleusercontent.com/a/wren'
  }
  spyOn(globalThis, 'fetch').mockImplementation((async (
    input: string | URL | Request,
    init?: RequestInit
  ) => {
    const request = input instanceof Request ? input : new Request(String(input), init)
    if (request.url === 'https://discord.com/api/oauth2/token')
      return Response.json({ access_token: 'discord-token', token_type: 'Bearer' })
    if (request.url === 'https://discord.com/api/v10/users/@me') return Response.json(discordUser)
    if (request.url === 'https://oauth2.googleapis.com/token') {
      tokenCalls.push(await request.text())
      return Response.json({
        access_token: 'google-token',
        token_type: 'Bearer',
        id_token: `${b64({ alg: 'RS256' })}.${b64(googleClaims)}.sig`
      })
    }
    return new Response('unexpected', { status: 500 })
  }) as unknown as typeof fetch)
  spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  ;(globalThis.fetch as unknown as { mockRestore(): void }).mockRestore()
  ;(console.error as unknown as { mockRestore(): void }).mockRestore()
})

function config(overrides: Partial<AuthConfig> = {}): AuthConfig {
  return {
    sql: testDatabase({
      sql: [SIGN_IN_SQL, PASSWORD_SIGN_IN_SQL, GOOGLE_SIGN_IN_SQL, LINKED_DISCORD_SQL]
    }),
    discord: { clientId: 'client', clientSecret: 'secret' },
    google: { clientId: 'g-client', clientSecret: 'g-secret' },
    password: { site: 'Test Town' },
    cookiePrefix: 'tt',
    frontDoor: '/app/',
    ...overrides
  }
}

const get = (path: string, cookie = '') => new Request(`${ORIGIN}${path}`, { headers: { cookie } })
const cookiesOf = (res: Response) => res.headers.getSetCookie().map(c => c.split(';')[0] ?? '')
const cookie = (res: Response, name: string) =>
  cookiesOf(res).find(x => x.startsWith(`${name}=`)) ?? ''
/** The cookies a sign-in leaves: the session and its freshness. */
const jar = (res: Response) => [cookie(res, 'tt_session'), cookie(res, 'tt_fresh')].join('; ')

async function answer(request: Request, c: AuthConfig): Promise<Response> {
  const res = await createAuth(c).handle(request, { waitUntil: () => undefined })
  if (res === null) throw new Error(`no answer for ${request.url}`)
  return res
}

/** A provider's round trip, `start` its first path: the answer the callback gives. */
async function roundTrip(
  c: AuthConfig,
  start: string,
  callback: string,
  oauth: string,
  session = ''
): Promise<Response> {
  const begin = await answer(get(start, session), c)
  const state = new URL(begin.headers.get('location') ?? '').searchParams.get('state')
  const jar = [cookie(begin, oauth), session].filter(Boolean).join('; ')
  return answer(get(`${callback}?code=abc&state=${state}`, jar), c)
}

const google = (c: AuthConfig, query = '?to=/app/x', session = '') =>
  roundTrip(
    c,
    `${AUTH_PATHS.googleSignIn}${query}`,
    AUTH_PATHS.googleCallback ?? '',
    'tt_google',
    session
  )
const discord = (c: AuthConfig, query = '?to=/app/x', session = '') =>
  roundTrip(c, `${AUTH_PATHS.signIn}${query}`, AUTH_PATHS.callback, 'tt_oauth', session)

async function who(c: AuthConfig, session: string): Promise<SessionAnswer | null> {
  const res = await answer(get(AUTH_PATHS.session, session), c)
  return res.status === 200 ? ((await res.json()) as SessionAnswer) : null
}

async function emailAccount(c: AuthConfig): Promise<string> {
  const res = await answer(
    new Request(`${ORIGIN}${AUTH_PATHS.signUp}`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'wren@example.com', password: 'correct horse', name: 'Wren' })
    }),
    c
  )
  return jar(res)
}

describe('Google sign-in', () => {
  test('sends the player to Google with PKCE, the account chooser and this origin’s callback', async () => {
    const res = await answer(get(AUTH_PATHS.googleSignIn ?? ''), config())
    const to = new URL(res.headers.get('location') ?? '')
    expect(to.origin).toBe('https://accounts.google.com')
    expect(to.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/auth/google/callback/`)
    expect(to.searchParams.get('scope')).toBe('openid email profile')
    expect(to.searchParams.get('code_challenge_method')).toBe('S256')
    expect(to.searchParams.get('prompt')).toBe('select_account')
  })

  test('makes the account on the first sign-in, and finds it again after', async () => {
    const c = config()
    const first = await google(c)
    expect(first.headers.get('location')).toBe('/app/x')
    const me = await who(c, cookie(first, 'tt_session'))
    expect(me?.name).toBe('Wren G')
    expect(me?.person).toBe(`account:${me?.account}`)
    expect(me?.methods).toEqual({ discord: false, google: true, password: false })
    const again = await who(c, jar(await google(c)))
    expect(again?.account).toBe(me?.account ?? 'none')
    expect(tokenCalls[0]).toContain('code_verifier=')
  })

  test('keeps the email only when Google says it is verified', async () => {
    const c = config()
    googleClaims.email_verified = false
    await google(c)
    expect(
      (await c.sql.first<{ email: string | null }>('select email from accounts'))?.email
    ).toBeNull()
  })

  test('never joins a password account by a matching email', async () => {
    const c = config()
    const mine = await who(c, await emailAccount(c))
    const viaGoogle = await who(c, jar(await google(c)))
    expect(viaGoogle?.account).not.toBe(mine?.account ?? 'none')
  })

  test('a forged or stale round trip signs no one in', async () => {
    const c = config()
    const res = await answer(get(`${AUTH_PATHS.googleCallback}?code=abc&state=forged`), c)
    expect(cookie(res, 'tt_session')).toBe('')
  })

  test('refuses a token Google issued for another client', async () => {
    const c = config()
    googleClaims.aud = 'someone-else'
    const res = await google(c)
    expect(cookie(res, 'tt_session')).toBe('')
  })

  test('Google going quiet ends the wait, marked failed', async () => {
    const c = config({ failedMark: 'signin=failed' })
    ;(globalThis.fetch as unknown as { mockImplementation(f: unknown): void }).mockImplementation(
      silent
    )
    const restore = shortLimits()
    try {
      expect(cookie(await google(c), 'signin')).toBe('signin=failed')
    } finally {
      restore()
    }
  })

  test('a site without `google` does not answer the routes', async () => {
    const auth = createAuth(config({ google: undefined }))
    expect(await auth.handle(get(AUTH_PATHS.googleSignIn ?? ''))).toBeNull()
  })
})

describe('attaching a sign-in to the account', () => {
  test('Discord attaches to an email account, which stays who it was to the rooms', async () => {
    const c = config()
    const session = await emailAccount(c)
    const before = await who(c, session)
    const res = await discord(c, '?link=1&to=/account/', session)
    expect(res.headers.get('location')).toBe('/account/')
    expect(cookie(res, 'tt_linked')).toBe('tt_linked=attached')
    expect(cookie(res, 'tt_session')).toBe('')
    const after = await who(c, session)
    expect(after?.account).toBe(before?.account ?? 'none')
    expect(after?.person).toBe(`account:${before?.account}`)
    expect(after?.methods).toEqual({ discord: true, google: false, password: true })
    const identity = await createAuth(c).identityOf(get('/', session))
    expect(identity?.discord).toBe('80351110224678912')
    expect(identity?.discordId).toBe(`account:${before?.account}`)
    // Signing in with that Discord now reaches the same account, still itself.
    const viaDiscord = await who(c, jar(await discord(c)))
    expect(viaDiscord?.account).toBe(before?.account ?? 'none')
    expect(viaDiscord?.name).toBe('Wren')
  })

  test('refuses a Discord another account signs in with, joining nothing', async () => {
    const c = config()
    const other = await who(c, jar(await discord(c)))
    const session = await emailAccount(c)
    const res = await discord(c, '?link=1', session)
    expect(cookie(res, 'tt_linked')).toBe('tt_linked=taken')
    expect((await who(c, session))?.methods?.discord).toBe(false)
    expect((await who(c, jar(await discord(c))))?.account).toBe(other?.account ?? 'none')
  })

  test('refuses a Discord attached to another email account', async () => {
    const c = config()
    await discord(c, '?link=1', await emailAccount(c))
    const second = jar(
      await answer(
        new Request(`${ORIGIN}${AUTH_PATHS.signUp}`, {
          method: 'POST',
          headers: { origin: ORIGIN, 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'two@example.com', password: 'correct horse' })
        }),
        c
      )
    )
    expect(cookie(await discord(c, '?link=1', second), 'tt_linked')).toBe('tt_linked=taken')
  })

  test('refuses a second Discord on an account that has one', async () => {
    const c = config()
    const session = jar(await discord(c))
    discordUser = { ...discordUser, id: '90000000000000001' }
    const res = await discord(c, '?link=1', session)
    expect(cookie(res, 'tt_linked')).toBe('tt_linked=has-other')
  })

  test('attaches Google to a Discord account', async () => {
    const c = config()
    const session = jar(await discord(c))
    const res = await google(c, '?link=1', session)
    expect(cookie(res, 'tt_linked')).toBe('tt_linked=attached')
    const viaGoogle = await who(c, jar(await google(c)))
    expect(viaGoogle?.person).toBe('80351110224678912')
  })

  test('a cancelled attach says so, and leaves the player signed in', async () => {
    const c = config()
    const session = await emailAccount(c)
    const begin = await answer(get(`${AUTH_PATHS.signIn}?link=1`, session), c)
    const jar = [cookie(begin, 'tt_oauth'), session].join('; ')
    const res = await answer(get(`${AUTH_PATHS.callback}?error=access_denied`, jar), c)
    expect(cookie(res, 'tt_linked')).toBe('tt_linked=failed')
    expect(await who(c, session)).not.toBeNull()
  })

  test('on a claimWaiting site, Discord made ahead for the player is taken over by signing in, not attached', async () => {
    const c = config({ claimWaiting: true })
    await c.sql.run(
      "insert into accounts (account_id, discord_id, created_at, updated_at) values ('ahead', 'pending:wren', 0, 0)"
    )
    const session = await emailAccount(c)
    const res = await discord(c, '?link=1', session)
    expect(cookie(res, 'tt_linked')).toBe('tt_linked=waiting')
  })

  test('asks for a fresh sign-in before attaching', async () => {
    const c = config()
    const session = (await emailAccount(c)).split('; ')[0] ?? ''
    const res = await discord(c, '?link=1', session)
    expect(cookie(res, 'tt_linked')).toBe('tt_linked=stale')
    expect((await who(c, session))?.methods?.discord).toBe(false)
  })

  test('a fresh-sign-in cookie cannot be made up from the session', async () => {
    const c = config()
    const session = (await emailAccount(c)).split('; ')[0] ?? ''
    const res = await discord(c, '?link=1', `${session}; tt_fresh=${'a'.repeat(64)}`)
    expect(cookie(res, 'tt_linked')).toBe('tt_linked=stale')
  })

  test('detaching signs out every other session', async () => {
    const c = config()
    const here = jar(await google(c))
    await discord(c, '?link=1', here)
    const elsewhere = jar(await google(c))
    const res = await answer(
      new Request(`${ORIGIN}${AUTH_PATHS.detach}`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: here, 'content-type': 'application/json' },
        body: JSON.stringify({ method: 'discord' })
      }),
      c
    )
    expect(res.status).toBe(204)
    expect(await who(c, here)).not.toBeNull()
    expect(await who(c, elsewhere)).toBeNull()
  })

  test('detaches an attached sign-in, never the last way in', async () => {
    const c = config()
    const session = jar(await google(c))
    const detach = (method: string, cookies = session) =>
      answer(
        new Request(`${ORIGIN}${AUTH_PATHS.detach}`, {
          method: 'POST',
          headers: { origin: ORIGIN, cookie: cookies, 'content-type': 'application/json' },
          body: JSON.stringify({ method })
        }),
        c
      )
    expect((await detach('google')).status).toBe(409)
    await discord(c, '?link=1', session)
    expect((await detach('google', session.split('; ')[0])).status).toBe(403)
    expect((await detach('google')).status).toBe(204)
    expect((await who(c, session))?.methods).toEqual({
      discord: true,
      google: false,
      password: false
    })
    expect((await detach('discord')).status).toBe(409)
  })

  test('detaches on a site with email sign-in alone', async () => {
    const c = config({
      sql: testDatabase({ sql: [SIGN_IN_SQL, PASSWORD_SIGN_IN_SQL, LINKED_DISCORD_SQL] }),
      google: undefined
    })
    const session = await emailAccount(c)
    await discord(c, '?link=1', session)
    const res = await answer(
      new Request(`${ORIGIN}${AUTH_PATHS.detach}`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: session, 'content-type': 'application/json' },
        body: JSON.stringify({ method: 'discord' })
      }),
      c
    )
    expect(res.status).toBe(204)
  })

  test('a password reset leaves attached Google and Discord on', async () => {
    const c = config()
    const session = await emailAccount(c)
    await discord(c, '?link=1&to=/account/', session)
    await google(c, '?link=1&to=/account/', session)
    const account = (await who(c, session))?.account ?? 'none'
    expect((await who(c, session))?.methods).toEqual({
      discord: true,
      google: true,
      password: true
    })
    await c.sql.run('update accounts set email_verified_at = 1')
    const token = await openLink(c.sql, account, 'reset', Date.now())
    const res = await answer(
      new Request(`${ORIGIN}${AUTH_PATHS.resetPassword}`, {
        method: 'POST',
        headers: { origin: ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ token, password: 'a whole new one' })
      }),
      c
    )
    expect(res.status).toBe(200)
    expect((await who(c, jar(res)))?.methods).toEqual({
      discord: true,
      google: true,
      password: true
    })
    // Whoever was in is out; either signs in to the same account as before.
    expect(await who(c, session)).toBeNull()
    for (const signIn of [discord, google])
      expect((await who(c, jar(await signIn(c))))?.account).toBe(account)
    const count = await c.sql.first<{ n: number }>('select count(*) as n from accounts')
    expect(count?.n).toBe(1)
  })

  test('a reset on an address nobody confirmed takes them off: a stranger may have attached them', async () => {
    const c = config()
    const stranger = await emailAccount(c)
    await discord(c, '?link=1&to=/account/', stranger)
    await google(c, '?link=1&to=/account/', stranger)
    const account = (await who(c, stranger))?.account ?? 'none'
    const token = await openLink(c.sql, account, 'reset', Date.now())
    const res = await answer(
      new Request(`${ORIGIN}${AUTH_PATHS.resetPassword}`, {
        method: 'POST',
        headers: { origin: ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ token, password: 'a whole new one' })
      }),
      c
    )
    expect((await who(c, jar(res)))?.methods).toEqual({
      discord: false,
      google: false,
      password: true
    })
    expect((await who(c, jar(await google(c))))?.account).not.toBe(account)
  })

  test('a reset that cannot take them off sets no password either', async () => {
    const base = config()
    const stranger = await emailAccount(base)
    await google(base, '?link=1&to=/account/', stranger)
    const account = (await who(base, stranger))?.account ?? 'none'
    const token = await openLink(base.sql, account, 'reset', Date.now())
    const hash = () =>
      base.sql.first<{ h: string }>(
        'select password_hash as h from accounts where account_id = ?',
        account
      )
    const before = await hash()
    const failing: AuthConfig = {
      ...base,
      sql: {
        async run(query, ...bindings) {
          if (query.includes('google_id = null')) throw new Error('D1 is away')
          await base.sql.run(query, ...bindings)
        },
        first: (q, ...b) => base.sql.first(q, ...b),
        all: (q, ...b) => base.sql.all(q, ...b)
      }
    }
    await createAuth(failing)
      .handle(
        new Request(`${ORIGIN}${AUTH_PATHS.resetPassword}`, {
          method: 'POST',
          headers: { origin: ORIGIN, 'content-type': 'application/json' },
          body: JSON.stringify({ token, password: 'a whole new one' })
        })
      )
      .catch(() => null)
    expect(await hash()).toEqual(before)
  })

  test('a sign-in detached while someone signs in with it opens no session', async () => {
    for (const [column, signIn] of [
      ['google_id', google],
      ['linked_discord_id', discord]
    ] as const) {
      const base = config()
      const session = await emailAccount(base)
      await google(base, '?link=1&to=/account/', session)
      await discord(base, '?link=1&to=/account/', session)
      // The owner detaches it just as the session is being opened.
      const sql = base.sql
      const racing: AuthConfig = {
        ...base,
        sql: {
          async run(query, ...bindings) {
            await sql.run(query, ...bindings)
            if (/insert into sessions/.test(query))
              await sql.run(`update accounts set ${column} = null`)
          },
          first: (q, ...b) => sql.first(q, ...b),
          all: (q, ...b) => sql.all(q, ...b)
        }
      }
      const res = await signIn(racing)
      expect(cookie(res, 'tt_session')).toBe('')
      expect(res.headers.get('location')).toBe('/app/x')
      const left = await sql.first<{ n: number }>('select count(*) as n from sessions')
      expect(left?.n).toBe(1)
    }
    expect(
      String((console.error as unknown as { mock: { calls: unknown[][] } }).mock.calls)
    ).toContain('detached while signing in')
  })

  test('signing out ends the recent sign-in too', async () => {
    const c = config()
    const session = await emailAccount(c)
    const out = await answer(
      new Request(`${ORIGIN}${AUTH_PATHS.signOut}`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: session }
      }),
      c
    )
    expect(out.status).toBe(204)
    expect(cookie(out, 'tt_fresh')).toBe('tt_fresh=')
    const left = await c.sql.first<{ n: number }>(
      "select count(*) as n from sign_in_tokens where kind = 'fresh'"
    )
    expect(left?.n).toBe(0)
  })

  test('changing the password leaves attached sign-ins on too', async () => {
    const c = config()
    const session = await emailAccount(c)
    await google(c, '?link=1&to=/account/', session)
    const res = await answer(
      new Request(`${ORIGIN}${AUTH_PATHS.changePassword}`, {
        method: 'POST',
        headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: session },
        body: JSON.stringify({ current: 'correct horse', password: 'a whole new one' })
      }),
      c
    )
    expect(res.status).toBe(204)
    expect((await who(c, jar(res)))?.methods).toEqual({
      discord: false,
      google: true,
      password: true
    })
  })

  test('signed out, it attaches nothing and says so', async () => {
    const c = config()
    const res = await google(c, '?link=1')
    expect(cookie(res, 'tt_linked')).toBe('tt_linked=signed-out')
    expect(cookie(res, 'tt_session')).toBe('')
  })
})
