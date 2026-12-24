import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { AuthConfig, AuthMail, SessionAnswer } from '../src/auth'
import { AUTH_PATHS, createAuth } from '../src/auth'
import {
  GOOGLE_SIGN_IN_SQL,
  LINKED_DISCORD_SQL,
  PASSWORD_SIGN_IN_SQL,
  SIGN_IN_SQL
} from '../src/d1'
import { testDatabase } from '../src/d1/testing'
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

describe('adding an email and password', () => {
  const post = (path: string | undefined, body: unknown, cookie = '') =>
    new Request(`${ORIGIN}${path}`, {
      method: 'POST',
      headers: { cookie, origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
  let sent: AuthMail[]
  const mailing = (): AuthConfig => {
    sent = []
    return config({
      password: {
        site: 'Test Town',
        mail: async mail => {
          sent.push(mail)
        }
      }
    })
  }
  const link = () => new URL(sent.at(-1)?.text.match(/https:\S+/)?.[0] ?? 'https://x.invalid')
  const ask = (c: AuthConfig, session: string, email = 'Wren@Example.com') =>
    answer(post(AUTH_PATHS.addEmail, { email, to: '/app/me' }, session), c)
  const choose = (c: AuthConfig, session: string, token = link().searchParams.get('token')) =>
    answer(
      post(AUTH_PATHS.addPassword, { token, password: 'correct horse', to: '/app/me' }, session),
      c
    )
  const signIn = (c: AuthConfig, email = 'wren@example.com') =>
    answer(post(AUTH_PATHS.passwordSignIn, { email, password: 'correct horse' }), c)
  const who = async (c: AuthConfig, session: string) =>
    (await (await answer(get(AUTH_PATHS.session, session), c)).json()) as SessionAnswer

  for (const [name, begin] of [
    ['Discord', discord],
    ['Google', google]
  ] as const)
    test(`signs in to the account made with ${name}, which keeps it`, async () => {
      const c = mailing()
      const session = jar(await begin(c))
      const before = await who(c, session)
      expect((await ask(c, session)).status).toBe(204)
      expect(sent[0]?.to).toBe('wren@example.com')
      expect(link().pathname).toBe('/add-password/')
      expect(link().searchParams.get('to')).toBe('/app/me')
      // Nothing of the address is on the account until its link is opened.
      expect((await who(c, session)).email).toBeUndefined()
      const done = await choose(c, session)
      expect(await done.json()).toEqual({ to: '/app/me' })
      const back = await who(c, jar(await signIn(c)))
      expect(back).toMatchObject({
        account: before.account,
        person: before.person,
        email: 'wren@example.com',
        emailVerified: true,
        methods: { ...before.methods, password: true }
      })
      expect((await who(c, jar(await begin(c)))).account).toBe(before.account)
      // Once, and only one.
      expect((await choose(c, session)).status).toBe(409)
      expect((await ask(c, session, 'other@example.com')).status).toBe(409)
    })

  test('asks for a sign-in just now', async () => {
    const c = mailing()
    const session = jar(await discord(c)).split('; ')[0] ?? ''
    expect((await ask(c, session)).status).toBe(403)
    expect((await ask(c, '')).status).toBe(401)
    expect(sent).toHaveLength(0)
  })

  test('its link works only for the account that asked, for the address it went to, for an hour', async () => {
    let clock = 1_800_000_000_000
    const c = { ...mailing(), now: () => clock }
    const session = jar(await discord(c))
    await ask(c, session)
    const token = link().searchParams.get('token') ?? ''
    expect((await choose(c, '')).status).toBe(401)
    expect((await choose(c, jar(await google(c)))).status).toBe(410)
    const [secret = ''] = token.split('.')
    expect((await choose(c, session, secret)).status).toBe(410)
    expect((await choose(c, session, `${secret}.${b64('else@example.com')}`)).status).toBe(410)
    clock += 60 * 60 * 1000
    expect((await choose(c, session)).status).toBe(410)
    expect((await signIn(c)).status).toBe(401)
  })

  test('refuses an address another account signs in with, before the link and after', async () => {
    const c = mailing()
    const session = jar(await discord(c))
    await ask(c, session)
    const token = link().searchParams.get('token')
    const made = await answer(
      post(AUTH_PATHS.signUp, { email: 'wren@example.com', password: 'somebody elses' }),
      c
    )
    expect(made.status).toBe(200)
    expect((await ask(c, session)).status).toBe(409)
    expect((await choose(c, session, token)).status).toBe(409)
    expect((await signIn(c)).status).toBe(401)
  })

  test('a reset link cannot add one, and says so when the email cannot go', async () => {
    const c = config()
    const session = jar(await discord(c))
    expect((await ask(c, session)).status).toBe(503)
    const { account } = await who(c, session)
    const reset = await openLink(c.sql, account, 'reset', Date.now(), 'wren@example.com')
    expect((await choose(c, session, reset)).status).toBe(410)
  })

  test('a Google account keeps following Google’s picture', async () => {
    const c = mailing()
    const session = jar(await google(c))
    await ask(c, session)
    await choose(c, session)
    googleClaims.picture = 'https://lh3.googleusercontent.com/a/new'
    expect((await who(c, jar(await google(c)))).avatarUrl).toBe(
      'https://lh3.googleusercontent.com/a/new'
    )
  })
})
