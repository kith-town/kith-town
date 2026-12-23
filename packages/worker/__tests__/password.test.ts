import { beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { AuthConfig, AuthMail, SessionAnswer } from '../src/auth'
import {
  AUTH_PATHS,
  checkPassword,
  createAuth,
  hashPassword,
  isDiscordId,
  LIMITS,
  normalEmail,
  passwordProblem
} from '../src/auth'
import { PASSWORD_SIGN_IN_SQL, passwordSignInSql, SIGN_IN_SQL } from '../src/d1'
import { testDatabase } from '../src/d1/testing'

const ORIGIN = 'https://site.example'
let sent: AuthMail[]
let clock: number

beforeEach(() => {
  sent = []
  clock = 1_800_000_000_000
  spyOn(console, 'error').mockImplementation(() => undefined)
})

function config(overrides: Partial<AuthConfig> = {}): AuthConfig {
  return {
    sql: testDatabase({ sql: [SIGN_IN_SQL, PASSWORD_SIGN_IN_SQL] }),
    cookiePrefix: 'tt',
    frontDoor: '/app/',
    password: {
      site: 'Test Town',
      mail: async mail => {
        sent.push(mail)
      }
    },
    now: () => clock,
    ...overrides
  }
}

interface Call {
  body?: unknown
  cookie?: string
  origin?: string
  ip?: string
}

const call = (
  path: string,
  { body, cookie = '', origin = ORIGIN, ip = '203.0.113.1' }: Call = {}
) =>
  new Request(`${ORIGIN}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { cookie, origin, 'cf-connecting-ip': ip, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  })

/** The answer, once whatever it left running (the forgot email) has finished. */
async function answer(request: Request, c: AuthConfig): Promise<Response> {
  const waiting: Promise<unknown>[] = []
  const res = await createAuth(c).handle(request, { waitUntil: p => void waiting.push(p) })
  await Promise.all(waiting)
  if (res === null) throw new Error(`no answer for ${request.url}`)
  return res
}

const sessionOf = (res: Response): string =>
  res.headers
    .getSetCookie()
    .map(x => x.split(';')[0] ?? '')
    .find(x => x.startsWith('tt_session=')) ?? ''

const tokenIn = (mail: AuthMail | undefined): string =>
  new URL(mail?.text.match(/https:\S+/)?.[0] ?? 'https://x.invalid').searchParams.get('token') ?? ''

async function who(c: AuthConfig, cookie: string): Promise<SessionAnswer | null> {
  const res = await answer(call(AUTH_PATHS.session, { cookie }), c)
  return res.status === 200 ? ((await res.json()) as SessionAnswer) : null
}

async function signUp(c: AuthConfig, email = 'wren@example.com', password = 'correct horse') {
  return answer(call(AUTH_PATHS.signUp ?? '', { body: { email, password, to: '/app/#/x' } }), c)
}

const signIn = (c: AuthConfig, email: string, password: string, ip?: string) =>
  answer(
    call(AUTH_PATHS.passwordSignIn ?? '', { body: { email, password }, ...(ip ? { ip } : {}) }),
    c
  )

describe('the stored password', () => {
  test('checks the password it was made from, and no other', async () => {
    const stored = await hashPassword('correct horse')
    expect(stored).toMatch(/^pbkdf2-sha256\$100000\$[0-9a-f]{32}\$[0-9a-f]{64}$/)
    expect(await checkPassword('correct horse', stored)).toBe(true)
    expect(await checkPassword('correct horsf', stored)).toBe(false)
  })

  test('salts each hash afresh', async () => {
    expect(await hashPassword('same')).not.toBe(await hashPassword('same'))
  })

  test('fails with no account or a hash it cannot read', async () => {
    expect(await checkPassword('anything', null)).toBe(false)
    expect(await checkPassword('anything', 'md5$1$00$00')).toBe(false)
    expect(await checkPassword('anything', 'pbkdf2-sha256$x$00$00')).toBe(false)
  })
})

describe('what is taken', () => {
  test('an address, trimmed and lowercased', () => {
    expect(normalEmail('  Wren@Example.COM ')).toBe('wren@example.com')
    expect(normalEmail('not an email')).toBeNull()
    expect(normalEmail('<wren@example.com>')).toBeNull()
    expect(normalEmail('x<a@evil.com>@example.com')).toBeNull()
    expect(normalEmail('wren+games@mail.example.co.uk')).toBe('wren+games@mail.example.co.uk')
    expect(normalEmail(`${'a'.repeat(250)}@b.co`)).toBeNull()
    expect(normalEmail(42)).toBeNull()
  })

  test('a password of 8 to 256 characters', () => {
    expect(passwordProblem('short')).toBe('Use at least 8 characters')
    expect(passwordProblem('long enough')).toBeNull()
    expect(passwordProblem('x'.repeat(257))).toBe('Use at most 256 characters')
    expect(passwordProblem(undefined)).toBe('Choose a password')
  })

  test('the migration names another accounts table, and only a plain name', () => {
    expect(passwordSignInSql('kith_accounts')).toContain('alter table kith_accounts add column')
    expect(() => passwordSignInSql('a; drop table x')).toThrow('Not a table name')
  })
})

describe('creating an account', () => {
  test('signs in at once, unconfirmed, as its own person, and sends a confirm link', async () => {
    const c = config()
    const res = await signUp(c, ' Wren@Example.com ')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ to: '/app/#/x' })
    const me = await who(c, sessionOf(res))
    expect(me?.email).toBe('wren@example.com')
    expect(me?.emailVerified).toBe(false)
    expect(me?.name).toBe('Player')
    expect(me?.person).toBe(`account:${me?.account}`)
    expect(isDiscordId(me?.person ?? '')).toBe(false)
    expect(isDiscordId('80351110224678912')).toBe(true)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.to).toBe('wren@example.com')
    expect(sent[0]?.subject).toBe('Confirm your email for Test Town')
    expect(sent[0]?.text).toContain(`${ORIGIN}/verify-email/?token=`)
  })

  test('refuses while this browser is signed in, leaving that session open', async () => {
    const c = config()
    const cookie = sessionOf(await signUp(c))
    const res = await answer(
      call(AUTH_PATHS.signUp ?? '', {
        body: { email: 'other@example.com', password: 'correct horse' },
        cookie
      }),
      c
    )
    expect(res.status).toBe(409)
    expect(await who(c, cookie)).not.toBeNull()
  })

  test('tells routes whether the address is confirmed', async () => {
    const c = config()
    const cookie = sessionOf(await signUp(c))
    const auth = createAuth(c)
    expect((await auth.identityOf(call('/', { cookie })))?.emailVerified).toBe(false)
    await answer(
      call(AUTH_PATHS.verifyEmail ?? '', { body: { token: tokenIn(sent[0]) }, cookie }),
      c
    )
    expect((await auth.identityOf(call('/', { cookie })))?.emailVerified).toBe(true)
  })

  test('refuses an address already in use, whatever its case', async () => {
    const c = config()
    await signUp(c)
    const again = await signUp(c, 'WREN@example.com')
    expect(again.status).toBe(409)
  })

  test('refuses a bad address or a short password, saving nothing', async () => {
    const c = config()
    expect((await signUp(c, 'nope')).status).toBe(400)
    expect((await signUp(c, 'wren@example.com', 'short')).status).toBe(400)
    expect((await signIn(c, 'wren@example.com', 'short')).status).toBe(401)
  })

  test('a cross-site POST is refused', async () => {
    const c = config()
    const res = await answer(
      call(AUTH_PATHS.signUp ?? '', {
        body: { email: 'wren@example.com', password: 'correct horse' },
        origin: 'https://evil.example'
      }),
      c
    )
    expect(res.status).toBe(403)
  })

  test('a site without `password` does not answer the routes', async () => {
    const auth = createAuth(config({ password: undefined }))
    expect(await auth.handle(call(AUTH_PATHS.signUp ?? '', { body: {} }))).toBeNull()
  })

  test('the confirm link confirms the address once', async () => {
    const c = config()
    const cookie = sessionOf(await signUp(c))
    const verify = (token: string, as = cookie) =>
      answer(call(AUTH_PATHS.verifyEmail ?? '', { body: { token }, cookie: as }), c)
    expect((await verify(tokenIn(sent[0]), '')).status).toBe(401)
    expect((await verify(tokenIn(sent[0]))).status).toBe(204)
    expect((await who(c, cookie))?.emailVerified).toBe(true)
    expect((await verify(tokenIn(sent[0]))).status).toBe(410)
  })

  test('an owner signed in elsewhere cannot vouch for a stranger’s account', async () => {
    const c = config()
    await signUp(c, 'victim@example.com')
    const strangers = sent[0]
    const owner = sessionOf(await signUp(c, 'owner@example.com'))
    const res = await answer(
      call(AUTH_PATHS.verifyEmail ?? '', { body: { token: tokenIn(strangers) }, cookie: owner }),
      c
    )
    expect(res.status).toBe(410)
  })

  test('keeps the account’s email empty until it is confirmed', async () => {
    const c = config()
    const cookie = sessionOf(await signUp(c))
    const email = async () =>
      (await c.sql.first<{ email: string | null }>('select email from accounts'))?.email
    expect(await email()).toBeNull()
    await answer(
      call(AUTH_PATHS.verifyEmail ?? '', { body: { token: tokenIn(sent[0]) }, cookie }),
      c
    )
    expect(await email()).toBe('wren@example.com')
  })
})

describe('signing in', () => {
  test('with the right password, to the same account', async () => {
    const c = config()
    const first = await who(c, sessionOf(await signUp(c)))
    const res = await signIn(c, 'WREN@example.com', 'correct horse')
    expect(res.status).toBe(200)
    expect((await who(c, sessionOf(res)))?.account).toBe(first?.account ?? 'none')
  })

  test('a wrong password and an unknown address answer alike', async () => {
    const c = config()
    await signUp(c)
    const wrong = await signIn(c, 'wren@example.com', 'wrong horse')
    const unknown = await signIn(c, 'nobody@example.com', 'correct horse')
    expect(wrong.status).toBe(401)
    expect(unknown.status).toBe(401)
    expect(await wrong.json()).toEqual(await unknown.json())
    expect(sessionOf(wrong)).toBe('')
  })

  test('stops a caller after too many tries at an address, until the window passes', async () => {
    const c = config()
    await signUp(c)
    for (let i = 0; i < LIMITS.signIn.max; i++)
      await signIn(c, 'wren@example.com', 'wrong horse', '198.51.100.7')
    const blocked = await signIn(c, 'wren@example.com', 'correct horse', '198.51.100.7')
    expect(blocked.status).toBe(429)
    expect(blocked.headers.get('retry-after')).toBe('900')
    // The account's owner, elsewhere, is not locked out by someone else's guesses.
    expect((await signIn(c, 'wren@example.com', 'correct horse', '192.0.2.1')).status).toBe(200)
    clock += LIMITS.signIn.windowMs + 1
    expect((await signIn(c, 'wren@example.com', 'correct horse', '198.51.100.7')).status).toBe(200)
  })

  test('counts an IPv6 caller by its /64, wherever in it the guesses come from', async () => {
    const c = config()
    await signUp(c)
    for (let i = 0; i < LIMITS.signIn.max; i++)
      await signIn(c, 'wren@example.com', 'wrong horse', `2001:db8:1:2::${(i + 1).toString(16)}`)
    const hop = await signIn(c, 'wren@example.com', 'correct horse', '2001:0db8:1:2:aa:bb:cc:dd')
    expect(hop.status).toBe(429)
    expect((await signIn(c, 'wren@example.com', 'correct horse', '2001:db8:1:3::1')).status).toBe(
      200
    )
  })

  test('stops one caller guessing across many addresses', async () => {
    const c = config()
    for (let i = 0; i < LIMITS.signInCaller.max; i++)
      await signIn(c, `guess${i}@example.com`, 'wrong horse', '198.51.100.7')
    expect((await signIn(c, 'other@example.com', 'x', '198.51.100.7')).status).toBe(429)
  })

  test('limits one caller asking for resets across many addresses', async () => {
    const c = config()
    const ask = (email: string) =>
      answer(call(AUTH_PATHS.forgotPassword ?? '', { body: { email } }), c)
    for (let i = 0; i < LIMITS.forgotCaller.max; i++)
      expect((await ask(`guess${i}@example.com`)).status).toBe(204)
    expect((await ask('one-more@example.com')).status).toBe(429)
  })

  test('keeps no address in the clear in its counts', async () => {
    const c = config()
    await signIn(c, 'wren@example.com', 'wrong horse')
    const keys = await c.sql.all<{ key: string }>('select key from sign_in_attempts')
    expect(keys.length).toBeGreaterThan(0)
    for (const { key } of keys) expect(key).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('forgetting a password', () => {
  test('an unknown address gets the same answer, and no email', async () => {
    const c = config()
    const res = await answer(
      call(AUTH_PATHS.forgotPassword ?? '', { body: { email: 'nobody@example.com' } }),
      c
    )
    expect(res.status).toBe(204)
    expect(sent).toHaveLength(0)
  })

  test('sends after answering, where the Worker hands in its context', async () => {
    const c = config()
    await signUp(c)
    const waiting: Promise<unknown>[] = []
    const ctx = { waitUntil: (p: Promise<unknown>) => void waiting.push(p) }
    const res = await createAuth(c).handle(
      call(AUTH_PATHS.forgotPassword ?? '', { body: { email: 'wren@example.com' } }),
      ctx
    )
    expect(res?.status).toBe(204)
    expect(waiting).toHaveLength(1)
    await Promise.all(waiting)
    expect(sent.at(-1)?.subject).toBe('Reset your Test Town password')
  })

  test('refuses to mail before answering: without the Worker context it is a 500', async () => {
    const res = await createAuth(config()).handle(
      call(AUTH_PATHS.forgotPassword ?? '', { body: { email: 'wren@example.com' } })
    )
    expect(res?.status).toBe(500)
    expect(sent).toHaveLength(0)
  })

  test('past an address’s limit it stops mailing, but answers the owner as ever', async () => {
    const c = config()
    await signUp(c)
    sent = []
    const ask = (ip: string) =>
      answer(call(AUTH_PATHS.forgotPassword ?? '', { body: { email: 'wren@example.com' }, ip }), c)
    for (let i = 0; i < LIMITS.forgotAddress.max; i++) await ask(`198.51.100.${i}`)
    expect(sent).toHaveLength(LIMITS.forgotAddress.max)
    const owner = await ask('192.0.2.1')
    expect(owner.status).toBe(204)
    expect(sent).toHaveLength(LIMITS.forgotAddress.max)
  })

  test('answers 503 where no mail is set up', async () => {
    const c = config({ password: { site: 'Test Town' } })
    const res = await answer(
      call(AUTH_PATHS.forgotPassword ?? '', { body: { email: 'wren@example.com' } }),
      c
    )
    expect(res.status).toBe(503)
  })

  test('the reset link sets a new password, closes every other session and signs in', async () => {
    const told: number[] = []
    const c = config({
      onNewPassword: async (_accountId, at) => {
        told.push(at)
        throw new Error('a site is away')
      }
    })
    const old = sessionOf(await signUp(c))
    await answer(call(AUTH_PATHS.forgotPassword ?? '', { body: { email: 'wren@example.com' } }), c)
    const mail = sent.at(-1)
    expect(mail?.subject).toBe('Reset your Test Town password')
    expect(mail?.text).toContain(`${ORIGIN}/reset-password/?token=`)
    const reset = (token: string) =>
      answer(
        call(AUTH_PATHS.resetPassword ?? '', { body: { token, password: 'battery staple' } }),
        c
      )
    // A confirm link is not a reset link.
    expect((await reset(tokenIn(sent[0]))).status).toBe(410)
    expect(told).toEqual([])
    const res = await reset(tokenIn(mail))
    expect(res.status).toBe(200)
    // The other sites hear of it, and none of them holds it up.
    expect(told).toEqual([clock])
    expect(await who(c, old)).toBeNull()
    expect((await who(c, sessionOf(res)))?.emailVerified).toBe(true)
    expect((await signIn(c, 'wren@example.com', 'correct horse')).status).toBe(401)
    expect((await signIn(c, 'wren@example.com', 'battery staple')).status).toBe(200)
    expect((await reset(tokenIn(mail))).status).toBe(410)
  })

  test('asking again leaves the link already sent working', async () => {
    const c = config()
    await signUp(c)
    const ask = (ip: string) =>
      answer(call(AUTH_PATHS.forgotPassword ?? '', { body: { email: 'wren@example.com' }, ip }), c)
    await ask('192.0.2.1')
    const owners = sent.at(-1)
    await ask('198.51.100.7')
    await ask('198.51.100.8')
    const res = await answer(
      call(AUTH_PATHS.resetPassword ?? '', {
        body: { token: tokenIn(owners), password: 'battery staple' }
      }),
      c
    )
    expect(res.status).toBe(200)
  })

  test('a reset link expires after an hour', async () => {
    const c = config()
    await signUp(c)
    await answer(call(AUTH_PATHS.forgotPassword ?? '', { body: { email: 'wren@example.com' } }), c)
    clock += 60 * 60 * 1000
    const res = await answer(
      call(AUTH_PATHS.resetPassword ?? '', {
        body: { token: tokenIn(sent.at(-1)), password: 'battery staple' }
      }),
      c
    )
    expect(res.status).toBe(410)
  })
})

describe('changing a password', () => {
  test('needs the current one, and closes every other session', async () => {
    const told: number[] = []
    const c = config({ onNewPassword: async (_accountId, at) => void told.push(at) })
    const here = sessionOf(await signUp(c))
    const elsewhere = sessionOf(await signIn(c, 'wren@example.com', 'correct horse'))
    const change = (current: string) =>
      answer(
        call(AUTH_PATHS.changePassword ?? '', {
          body: { current, password: 'battery staple' },
          cookie: here
        }),
        c
      )
    expect((await change('wrong horse')).status).toBe(403)
    expect(told).toEqual([])
    const changed = await change('correct horse')
    expect(changed.status).toBe(204)
    expect(told).toEqual([clock])
    // This browser carries on under a new session; the old cookie, anywhere, is out.
    expect(await who(c, sessionOf(changed))).not.toBeNull()
    expect(await who(c, here)).toBeNull()
    expect(await who(c, elsewhere)).toBeNull()
    expect((await signIn(c, 'wren@example.com', 'battery staple')).status).toBe(200)
  })

  test('spends a reset link sent before it', async () => {
    const c = config()
    const cookie = sessionOf(await signUp(c))
    await answer(call(AUTH_PATHS.forgotPassword ?? '', { body: { email: 'wren@example.com' } }), c)
    await answer(
      call(AUTH_PATHS.changePassword ?? '', {
        body: { current: 'correct horse', password: 'battery staple' },
        cookie
      }),
      c
    )
    const res = await answer(
      call(AUTH_PATHS.resetPassword ?? '', {
        body: { token: tokenIn(sent.at(-1)), password: 'mallory was here' }
      }),
      c
    )
    expect(res.status).toBe(410)
  })

  test('signed out, it is a 401', async () => {
    const res = await answer(
      call(AUTH_PATHS.changePassword ?? '', { body: { current: 'x', password: 'y' } }),
      config()
    )
    expect(res.status).toBe(401)
  })

  test('sends confirm links to one address only so often', async () => {
    const c = config()
    const cookie = sessionOf(await signUp(c))
    const resend = (ip: string) =>
      answer(call(AUTH_PATHS.changePassword ?? '', { body: { resend: true }, cookie, ip }), c)
    // Sign-up's own confirm mail counts too.
    for (let i = 1; i < LIMITS.forgotAddress.max; i++) await resend(`198.51.100.${i}`)
    expect((await resend('192.0.2.1')).status).toBe(429)
    expect(sent).toHaveLength(LIMITS.forgotAddress.max)
  })

  test('sends the confirm link again on request', async () => {
    const c = config()
    const cookie = sessionOf(await signUp(c))
    const res = await answer(
      call(AUTH_PATHS.changePassword ?? '', { body: { resend: true }, cookie }),
      c
    )
    expect(res.status).toBe(204)
    expect(sent).toHaveLength(2)
    const res2 = await answer(
      call(AUTH_PATHS.verifyEmail ?? '', { body: { token: tokenIn(sent[1]) }, cookie }),
      c
    )
    expect(res2.status).toBe(204)
  })
})
