import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { STATE_COOKIE } from '../src/console/cookies.ts'
import { NO_SITES, testEnv, visitor } from './helpers.ts'

/**
 * Linking Google, and adding an email and password, to an account made with
 * Discord (Jrvs, 24 Dec: "users on all sites should be able to link google
 * accounts and discord accounts after signing up").
 */
let mail: { to: string; text: string }[]
let google: { sub: string; email: string; email_verified: boolean }

const call = visitor(() =>
  testEnv({
    ...NO_SITES,
    GOOGLE_SIGN_IN_CLIENT_ID: 'g-client',
    GOOGLE_SIGN_IN_CLIENT_SECRET: 'g-secret',
    EMAIL: {
      send: async (message: { to: string; text: string }) => {
        mail.push(message)
      }
    } as never
  })
)

const jarOf = (response: Response): string =>
  response.headers
    .getSetCookie()
    .map(line => line.split(';')[0] ?? '')
    .filter(pair => !pair.endsWith('='))
    .join('; ')

const b64 = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

beforeEach(async () => {
  mail = []
  google = { sub: 'g-1', email: 'ada@gmail.example', email_verified: true }
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.includes('googleapis.com/token'))
      return Response.json({
        access_token: 'g',
        token_type: 'Bearer',
        id_token: `${b64({ alg: 'RS256' })}.${b64({
          iss: 'https://accounts.google.com',
          aud: 'g-client',
          name: 'Ada G',
          ...google
        })}.sig`
      })
    if (url.includes('/oauth2/token'))
      return Response.json({ access_token: 'at-1', refresh_token: 'rt-1', expires_in: 604_800 })
    if (url.includes('/users/@me'))
      return Response.json({ id: '1001', username: 'ada', global_name: 'Ada' })
    return Response.json({})
  }) as typeof fetch
  for (const table of ['sign_in_tokens', 'sign_in_sessions', 'sign_in_accounts', 'users'])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
})

/** Signed in with Discord: the session, and the proof it was just now. */
const withDiscord = async () => {
  const back = await call('/console/callback?code=c1&state=s1', { cookie: `${STATE_COOKIE}=s1` })
  expect(back.status).toBe(302)
  return jarOf(back)
}

/** Google's round trip from `path`, which must lead to it. */
const throughGoogle = async (path: string, cookie = '') => {
  const begin = await call(path, { cookie })
  const at = new URL(begin.headers.get('location') ?? '')
  expect(at.hostname).toBe('accounts.google.com')
  return call(`/auth/google/callback/?code=c&state=${at.searchParams.get('state')}`, {
    cookie: [jarOf(begin), cookie].filter(Boolean).join('; ')
  })
}

const signIns = async (cookie: string) => (await call('/console/me/sign-ins', { cookie })).json()
const address = async (cookie: string) =>
  (
    (await (await call('/api/v1/me/email-reminders', { cookie })).json()) as {
      address: string | null
    }
  ).address
const personOf = async (cookie: string) =>
  ((await (await call('/api/v1/session', { cookie })).json()) as { user?: { id: string } }).user?.id

const only = (cookie: string, name: string) =>
  cookie.split('; ').find(pair => pair.startsWith(`${name}=`)) ?? ''

describe('an account made with Discord', () => {
  it('links Google, which then opens the same account, and comes off again', async () => {
    const ada = await withDiscord()
    expect(await signIns(ada)).toEqual({
      attached: [],
      elsewhere: false,
      has: { discord: true, google: false, email: null },
      own: 'discord',
      fresh: true,
      google: true
    })
    const start = await call('/console/link/google', { cookie: ada })
    expect(start.headers.get('location')).toBe('/auth/google/sign-in/?link=1&to=%2Faccount')
    const back = await throughGoogle(start.headers.get('location') ?? '', ada)
    expect(back.headers.get('location')).toBe('/account')
    expect(only(jarOf(back), 'kith_linked')).toBe('kith_linked=attached')
    expect(await signIns(ada)).toMatchObject({ attached: ['google'], has: { google: true } })
    // Reminders by email can go to the address Google confirmed, for as long as it is linked.
    expect(await address(ada)).toBe('ada@gmail.example')
    const byGoogle = jarOf(await throughGoogle('/auth/google/sign-in/'))
    expect(await personOf(byGoogle)).toBe(await personOf(ada))
    const off = await call('/console/me/sign-ins/detach', {
      method: 'POST',
      cookie: ada,
      body: { method: 'google' }
    })
    expect(off.status).toBe(200)
    expect(await signIns(ada)).toMatchObject({ has: { google: false } })
    const kept = await env.DB.prepare('SELECT email FROM sign_in_accounts').first()
    expect(kept).toEqual({ email: null })
  })

  it('says when that Google has an account of its own', async () => {
    await throughGoogle('/auth/google/sign-in/')
    const ada = await withDiscord()
    const back = await throughGoogle('/auth/google/sign-in/?link=1&to=/account', ada)
    expect(only(jarOf(back), 'kith_linked')).toBe('kith_linked=taken')
    expect(await signIns(ada)).toMatchObject({ has: { google: false } })
  })

  it('signs in again first, by a way it has, when that was a while ago', async () => {
    const stale = only(await withDiscord(), 'kith_session')
    expect(await signIns(stale)).toMatchObject({ fresh: false })
    const sent = await call('/console/link/google', { cookie: stale })
    expect(sent.headers.get('location')).toBe(
      '/sign-in/?to=%2Fconsole%2Flink%2Fgoogle&with=discord'
    )
    const out = await call('/console/link/google')
    expect(out.headers.get('location')).toBe('/sign-in/?to=%2Fconsole%2Flink%2Fgoogle')
  })

  it('adds an email and password, which then open the same account', async () => {
    const ada = await withDiscord()
    const asked = await call('/auth/email/add/', {
      method: 'POST',
      cookie: ada,
      body: { email: 'ada@example.com', to: '/account' }
    })
    expect(asked.status).toBe(204)
    const link = new URL(mail[0]?.text.match(/https:\S+/)?.[0] ?? '')
    expect(link.pathname).toBe('/add-password/')
    const password = 'a long enough password'
    const added = await call('/auth/password/add/', {
      method: 'POST',
      cookie: ada,
      body: { token: link.searchParams.get('token'), password, to: '/account' }
    })
    expect(await added.json()).toEqual({ to: '/account' })
    expect(await signIns(ada)).toMatchObject({
      has: { discord: true, email: 'ada@example.com' },
      own: 'email discord'
    })
    const byEmail = await call('/auth/password/sign-in/', {
      method: 'POST',
      body: { email: 'ada@example.com', password }
    })
    expect(byEmail.status).toBe(200)
    expect(await personOf(jarOf(byEmail))).toBe(await personOf(ada))
  })
})

describe('a Discord linked to an account made another way', () => {
  it('signs in without the proof that changing sign-ins asks for', async () => {
    await throughGoogle('/auth/google/sign-in/')
    await env.DB.prepare("UPDATE sign_in_accounts SET linked_discord_id = '1001'").run()
    const cookie = await withDiscord()
    expect(only(cookie, 'kith_fresh')).toBe('')
  })
})
