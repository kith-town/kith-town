import { PASS_MS } from '../src/auth/store'
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { AuthConfig, SessionAnswer } from '../src/auth'
import {
  accountForPerson,
  accountIdOfPerson,
  AUTH_PATHS,
  createAuth,
  openSession,
  waitingFor
} from '../src/auth'
import { markVerified, openLink } from '../src/auth/password'
import {
  HAND_OFF_SQL,
  HAND_OFF_TIE_SQL,
  LINKED_DISCORD_SQL,
  PASSWORD_SIGN_IN_SQL,
  SIGN_IN_SQL
} from '../src/d1'
import { seedAccounts, testDatabase } from '../src/d1/testing'

/** Two family sites, each its own Worker and database: `su` and `kith`. */
const SU = 'https://su.example'
const KITH = 'https://kith.example'
const SITES = { su: `${SU}/auth/hand-off/`, kith: `${KITH}/auth/hand-off/` }
const WREN = '80351110224678912'
const ON = { trusts: 'kith', centralNames: true }

let clock: number
let su: AuthConfig
let kith: AuthConfig
/** The POSTs that reached a site's hand-off, as its Worker's fetch made them. */
let redeemed: Request[]

const site = (self: 'su' | 'kith', origin: string, overrides: Partial<AuthConfig> = {}) => ({
  config: {
    sql: testDatabase({ sql: [SIGN_IN_SQL, HAND_OFF_SQL, HAND_OFF_TIE_SQL] }),
    discord: { clientId: 'client', clientSecret: 'secret' },
    cookiePrefix: self,
    frontDoor: '/',
    handOff: {
      self,
      sites: SITES,
      ...(self === 'su' ? { trusts: 'kith', centralNames: true } : {})
    },
    now: () => clock,
    ...overrides
  } satisfies AuthConfig,
  origin
})

beforeEach(() => {
  clock = 1_000_000
  redeemed = []
  su = site('su', SU).config
  kith = site('kith', KITH).config
  spyOn(globalThis, 'fetch').mockImplementation((async (
    input: string | URL | Request,
    init?: RequestInit
  ) => {
    const request = new Request(input instanceof Request ? input.url : String(input), init)
    redeemed.push(request.clone())
    const target = request.url.startsWith(KITH) ? kith : request.url.startsWith(SU) ? su : null
    if (target === null) return new Response('unexpected', { status: 500 })
    return (await createAuth(target).handle(request)) ?? new Response('none', { status: 404 })
  }) as unknown as typeof fetch)
  spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  ;(globalThis.fetch as unknown as { mockRestore(): void }).mockRestore()
  ;(console.error as unknown as { mockRestore(): void }).mockRestore()
})

const cookies = (res: Response) => res.headers.getSetCookie().map(c => c.split(';')[0] ?? '')
const cookieNamed = (res: Response, name: string) =>
  cookies(res).find(c => c.startsWith(`${name}=`)) ?? ''

async function answer(c: AuthConfig, url: string, cookie = ''): Promise<Response> {
  const res = await createAuth(c).handle(new Request(url, { headers: { cookie } }))
  if (res === null) throw new Error(`no answer for ${url}`)
  return res
}

const location = (res: Response) => res.headers.get('location') ?? ''

/** A session on `kith` for Wren, as if Discord had signed them in there. */
async function signedInOnKith(): Promise<string> {
  seedAccounts(kith.sql as ReturnType<typeof testDatabase>, {
    accountId: 'kith-wren',
    discordId: WREN,
    name: 'Wren'
  })
  return `kith_session=${await openSession(kith.sql, 'kith-wren', clock)}`
}

/** Another session on `kith` for whoever is signed in there. */
async function signedInAgain(): Promise<string> {
  const row = await kith.sql.first<{ account_id: string }>('select account_id from sessions')
  return `kith_session=${await openSession(kith.sql, row?.account_id ?? '', clock)}`
}

/**
 * The whole hand-off, following the browser's redirects: a link to `su` from
 * `kith`, with Kith's session cookie. What `su` answers last.
 */
async function handedOff(kithSession: string, to = '/build/#/mech', signIn?: string) {
  const button = signIn === undefined ? '' : `&sign-in=${signIn}`
  const leave = await answer(
    su,
    `${SU}/auth/hand-off/?from=kith&to=${encodeURIComponent(to)}${button}`
  )
  const handOff = cookies(leave).find(c => c.startsWith('su_handoff_')) ?? ''
  let give = await answer(kith, location(leave), kithSession)
  const provider = new URL(location(give), KITH)
  // The button's Discord, gone through with as the same account: a session of its own.
  if (provider.pathname === AUTH_PATHS.signIn)
    give = await answer(kith, `${KITH}${provider.searchParams.get('to')}`, await signedInAgain())
  const back = await answer(su, location(give), handOff)
  return { leave, give, back, handOff }
}

async function whoOnSu(session: string): Promise<SessionAnswer | null> {
  const res = await answer(su, `${SU}${AUTH_PATHS.session}`, session)
  return res.status === 200 ? ((await res.json()) as SessionAnswer) : null
}

describe('a "Sign in" button while the trusted site is away', () => {
  const press = async (well: () => Promise<Response>, ownSignIn?: string) => {
    ;(globalThis.fetch as unknown as { mockImplementation(f: unknown): void }).mockImplementation(
      async (input: string | URL) => {
        asked.push(String(input))
        return well()
      }
    )
    const handOff = { self: 'su', sites: SITES, ...ON, health: '/healthz', ownSignIn }
    const { config } = site('su', SU, { handOff, failedMark: 'm=failed', awayMark: 'm=away' })
    return answer(config, `${SU}/auth/hand-off/?from=kith&sign-in=1&to=%2Fbuild%2F`)
  }
  let asked: string[]
  beforeEach(() => {
    asked = []
  })

  test('is sent there when it is well', async () => {
    const res = await press(async () => Response.json({ ok: true }))
    expect(asked).toEqual([`${KITH}/healthz`])
    expect(location(res)).toStartWith(`${KITH}/auth/hand-off/`)
    expect(cookieNamed(res, 'm')).toBe('')
  })

  test.each([
    ['answers with an error', async () => new Response('', { status: 503 })],
    ['does not answer', () => Promise.reject(new TypeError('gone'))]
  ])('stays here, told so, when it %s', async (_, well) => {
    const res = await press(well)
    expect(location(res)).toBe('/build/')
    expect(cookies(res)).toEqual(['m=away'])
    expect(location(await press(well, '/sign-in/'))).toBe('/sign-in/?to=%2Fbuild%2F')
  })

  test('is told nothing of it any more once signed in, though the marks are two cookies', async () => {
    su = { ...su, failedMark: 'm=failed', awayMark: 'kith=away' }
    const { back } = await handedOff(await signedInOnKith(), '/build/', '1')
    expect(cookies(back)).toEqual(expect.arrayContaining(['m=', 'kith=']))
  })
})

describe('handing a signed-in visitor on to a sibling site', () => {
  test('a link from Kith lands on SU signed in, on the page it named', async () => {
    const { leave, give, back } = await handedOff(await signedInOnKith())
    const ask = new URL(location(leave))
    expect(ask.origin + ask.pathname).toBe(`${KITH}/auth/hand-off/`)
    expect(ask.searchParams.get('for')).toBe('su')
    expect(ask.searchParams.get('challenge')).toMatch(/^[0-9a-f]{64}$/)
    expect(leave.headers.get('set-cookie')).toContain('Path=/auth/; Max-Age=1800; HttpOnly')
    const reply = new URL(location(give))
    expect(reply.origin + reply.pathname).toBe(`${SU}/auth/hand-off/`)
    expect(reply.searchParams.get('code')).toMatch(/^[0-9a-f]{64}$/)
    expect(location(back)).toBe('/build/#/mech')
    const who = await whoOnSu(cookieNamed(back, 'su_session'))
    expect(who?.person).toBe(WREN)
    expect(who?.name).toBe('Wren')
    // The redeem carried the verifier, never the challenge.
    const body = (await redeemed[0]?.json()) as { verifier: string; for: string }
    expect(body.for).toBe('su')
    expect(body.verifier).not.toBe(ask.searchParams.get('challenge'))
  })

  test('signed out here, a session still open on Kith signs nobody back in unasked', async () => {
    const kithSession = await signedInOnKith()
    const session = cookieNamed((await handedOff(kithSession)).back, 'su_session')
    const own = { ...su, handOff: { ...su.handOff!, ownSignIn: '/sign-in/' } }
    const out = await createAuth(own).handle(
      new Request(`${SU}${AUTH_PATHS.signOut}`, {
        method: 'POST',
        headers: { cookie: session, origin: SU }
      })
    )
    const left = cookieNamed(out!, 'su_left')
    expect(left).toBe('su_left=1')
    // Kith keeps its own.
    expect(
      location(
        await answer(
          kith,
          location(await answer(su, `${SU}/auth/hand-off/?from=kith&to=/`)),
          kithSession
        )
      )
    ).toContain('code=')

    const link = await answer(own, `${SU}/auth/hand-off/?from=kith&to=/x`, left)
    expect(location(link)).toBe('/x')
    const button = `${SU}/auth/hand-off/?from=kith&to=/x&sign-in=`
    expect(location(await answer(own, `${button}1`, left))).toBe('/sign-in/?to=%2Fx')
    // Without a page of its own the button still signs in, as does a provider's.
    expect(location(await answer(su, `${button}1`, left))).toStartWith(KITH)
    const leave = await answer(own, `${button}discord`, left)
    // Discord asks who, also with nobody signed in on Kith.
    const nobody = new URL(location(await answer(kith, location(leave))), KITH)
    expect(nobody.searchParams.get('choose')).toBe('1')
    const to = new URL(
      location(await answer(kith, location(leave), kithSession)),
      KITH
    ).searchParams.get('to')
    const give = await answer(kith, `${KITH}${to}`, await signedInAgain())
    const back = await answer(own, location(give), `${left}; ${cookies(leave)[0]}`)
    expect(cookieNamed(back, 'su_session')).not.toBe('')
    expect(cookieNamed(back, 'su_left')).toBe('su_left=')
  })

  test('the hand-off cookie is cleared on the way back', async () => {
    const { back, handOff } = await handedOff(await signedInOnKith())
    const name = handOff.split('=')[0] ?? ''
    expect(name).toMatch(/^su_handoff_[A-Za-z0-9_-]+$/)
    expect(cookieNamed(back, name)).toBe(`${name}=`)
  })

  test('two hand-offs at once (two tabs) both land signed in', async () => {
    const kithSession = await signedInOnKith()
    const leaveA = await answer(su, `${SU}/auth/hand-off/?from=kith&to=/a`)
    const leaveB = await answer(su, `${SU}/auth/hand-off/?from=kith&to=/b`)
    const jar = [cookies(leaveA)[0], cookies(leaveB)[0]].join('; ')
    const giveA = await answer(kith, location(leaveA), kithSession)
    const giveB = await answer(kith, location(leaveB), kithSession)
    const backA = await answer(su, location(giveA), jar)
    const backB = await answer(su, location(giveB), jar)
    expect(location(backA)).toBe('/a')
    expect(location(backB)).toBe('/b')
    expect(cookieNamed(backA, 'su_session')).not.toBe('')
    expect(cookieNamed(backB, 'su_session')).not.toBe('')
  })

  test('a second visit signs in to the same account', async () => {
    const kithSession = await signedInOnKith()
    const first = await whoOnSu(cookieNamed((await handedOff(kithSession)).back, 'su_session'))
    const second = await whoOnSu(cookieNamed((await handedOff(kithSession)).back, 'su_session'))
    expect(second?.account).toBe(first?.account ?? 'missing')
  })

  test('already signed in here, the link goes straight to the page', async () => {
    const kithSession = await signedInOnKith()
    const session = cookieNamed((await handedOff(kithSession)).back, 'su_session')
    const res = await answer(su, `${SU}/auth/hand-off/?from=kith&to=/build/`, session)
    expect(location(res)).toBe('/build/')
    expect(cookies(res)).toEqual([])
  })

  test('signed out on Kith too: lands on the page signed out', async () => {
    const { give, back } = await handedOff('')
    expect(new URL(location(give)).searchParams.get('none')).toBe('1')
    expect(location(back)).toBe('/build/#/mech')
    expect(cookieNamed(back, 'su_session')).toBe('')
    expect(redeemed).toEqual([])
  })

  test('a sibling it does not list, or none: straight to the page, nobody asked', async () => {
    for (const from of ['evil', 'su', 'constructor', '']) {
      const res = await answer(su, `${SU}/auth/hand-off/?from=${from}&to=/x`)
      expect(location(res)).toBe('/x')
      expect(cookies(res)).toEqual([])
    }
  })

  test('`to` stays on this site', async () => {
    const res = await answer(
      su,
      `${SU}/auth/hand-off/?from=kith&to=${encodeURIComponent('//evil.example/')}`
    )
    const state = new URL(location(res)).searchParams.get('state') ?? ''
    const saved = cookies(res).find(c => c.startsWith('su_handoff_')) ?? ''
    const back = await answer(su, `${SU}/auth/hand-off/?state=${state}&none=1`, saved)
    expect(location(back)).toBe('/')
  })
})

describe('giving a pass', () => {
  const give = (query: string, cookie = '') =>
    answer(kith, `${KITH}/auth/hand-off/?${query}`, cookie)
  const challenge = 'a'.repeat(64)
  const state = 'S'.repeat(22)

  test('only to a sibling it lists', async () => {
    const session = await signedInOnKith()
    for (const audience of ['evil', 'kith', '__proto__'])
      expect(
        (await give(`for=${audience}&state=${state}&challenge=${challenge}`, session)).status
      ).toBe(400)
  })

  test('only with a well-formed state and challenge', async () => {
    const session = await signedInOnKith()
    expect((await give(`for=su&state=short&challenge=${challenge}`, session)).status).toBe(400)
    expect((await give(`for=su&state=${state}&challenge=nothex`, session)).status).toBe(400)
  })

  test('never to an address that is not https', async () => {
    kith = site('kith', KITH, {
      handOff: { self: 'kith', sites: { su: 'javascript:alert(1)' } }
    }).config
    const session = await signedInOnKith()
    expect((await give(`for=su&state=${state}&challenge=${challenge}`, session)).status).toBe(400)
  })

  test('none for an account made ahead, which is nobody yet', async () => {
    seedAccounts(kith.sql as ReturnType<typeof testDatabase>, {
      accountId: 'ahead',
      discordId: waitingFor('wren')
    })
    const session = `kith_session=${await openSession(kith.sql, 'ahead', clock)}`
    const res = await give(`for=su&state=${state}&challenge=${challenge}`, session)
    expect(new URL(location(res)).searchParams.get('none')).toBe('1')
  })

  test('signed out, a "Sign in with" button goes to the sign-in page, in the sibling’s brand', async () => {
    kith = site('kith', KITH, {
      handOff: { self: 'kith', sites: SITES, signInPage: '/sign-in/' }
    }).config
    const res = await give(`for=su&state=${state}&challenge=${challenge}&sign-in=1`)
    const page = new URL(location(res), KITH)
    expect(page.pathname).toBe('/sign-in/')
    expect(page.searchParams.get('site')).toBe('su')
    expect(page.searchParams.get('to')).toBe(
      `/auth/hand-off/?for=su&state=${state}&challenge=${challenge}&sign-in=1`
    )
    // Turned back at a provider, they are asked there again, and may go through this time.
    const again = await give(`for=su&state=${state}&challenge=${challenge}&sign-in=1&none=1`)
    expect(location(again)).toBe(location(res))
    // A plain link never asks: back signed out.
    const link = await give(`for=su&state=${state}&challenge=${challenge}`)
    expect(new URL(location(link)).searchParams.get('none')).toBe('1')
  })

  test('a sign-up never confirmed does not stand between the button and Discord', async () => {
    kith = site('kith', KITH, {
      sql: testDatabase({
        sql: [SIGN_IN_SQL, HAND_OFF_SQL, HAND_OFF_TIE_SQL, PASSWORD_SIGN_IN_SQL, LINKED_DISCORD_SQL]
      })
    }).config
    seedAccounts(kith.sql as ReturnType<typeof testDatabase>, {
      accountId: 'unconfirmed',
      discordId: 'none'
    })
    await kith.sql.run(
      "update accounts set discord_id = null, password_email = 'bea@example.com' where account_id = 'unconfirmed'"
    )
    const session = `kith_session=${await openSession(kith.sql, 'unconfirmed', clock)}`
    const ask = `for=su&state=${state}&challenge=${challenge}&sign-in=discord`
    const res = await give(ask, session)
    const discord = new URL(location(res), KITH)
    expect(discord.pathname).toBe(AUTH_PATHS.signIn)
    // Back without a sign-in, it stops there rather than going round again.
    const again = await give(`${ask}&tried=1`, session)
    expect(new URL(location(again)).searchParams.get('none')).toBe('1')
  })

  test('signed in here, "Continue with Discord" still asks Discord who, and turning back signs nobody in', async () => {
    const session = await signedInOnKith()
    const ask = `for=su&state=${state}&challenge=${challenge}&sign-in=discord`
    const discord = new URL(location(await give(ask, session)), KITH)
    expect(discord.pathname).toBe(AUTH_PATHS.signIn)
    expect(discord.searchParams.get('choose')).toBe('1')
    const resume = `${KITH}${discord.searchParams.get('to')}`
    const stayed = await answer(kith, resume, session)
    expect(new URL(location(stayed)).searchParams.get('none')).toBe('1')
    // Nor where another tab has signed in meanwhile: the provider's own way back says so.
    const cancelled = await answer(
      kith,
      `${KITH}${AUTH_PATHS.callback}?error=access_denied`,
      `${await signedInAgain()}; ${cookies(await answer(kith, `${KITH}${discord.pathname}${discord.search}`))[0]}`
    )
    expect(location(cancelled)).toContain('none=1')
    const meanwhile = await answer(kith, `${KITH}${location(cancelled)}`, await signedInAgain())
    expect(new URL(location(meanwhile)).searchParams.has('code')).toBe(false)
    const went = await answer(kith, resume, await signedInAgain())
    expect(new URL(location(went)).searchParams.get('code')).toMatch(/^[0-9a-f]{64}$/)
  })

  test('the button’s ask travels with the hand-off', async () => {
    const leave = await answer(su, `${SU}/auth/hand-off/?from=kith&to=/&sign-in=1`)
    expect(new URL(location(leave)).searchParams.get('sign-in')).toBe('1')
  })
})

describe('redeeming a pass', () => {
  /** A pass Kith gave SU, and the verifier SU kept. */
  async function pass() {
    const kithSession = await signedInOnKith()
    const leave = await answer(su, `${SU}/auth/hand-off/?from=kith&to=/`)
    const give = await answer(kith, location(leave), kithSession)
    const code = new URL(location(give)).searchParams.get('code') ?? ''
    const saved = JSON.parse(
      atob(
        ((cookies(leave).find(c => c.startsWith('su_handoff_')) ?? '').split('=')[1] ?? '')
          .replace(/-/g, '+')
          .replace(/_/g, '/')
      )
    ) as { verifier: string }
    return { code, verifier: saved.verifier, leave, give }
  }
  const redeem = (body: unknown) =>
    createAuth(kith).handle(
      new Request(`${KITH}/auth/hand-off/`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    )

  test('answers who it is, once', async () => {
    const { code, verifier } = await pass()
    const first = await redeem({ code, verifier, for: 'su' })
    expect(first?.status).toBe(200)
    expect(await first?.json()).toEqual({
      account: 'kith-wren',
      discordId: WREN,
      attachedDiscord: null,
      name: 'Wren',
      avatarUrl: null
    })
    expect(first?.headers.get('cache-control')).toBe('no-store')
    expect((await redeem({ code, verifier, for: 'su' }))?.status).toBe(401)
  })

  test('refuses the wrong verifier, and the pass is spent', async () => {
    const { code, verifier } = await pass()
    expect((await redeem({ code, verifier: 'x'.repeat(43), for: 'su' }))?.status).toBe(401)
    expect((await redeem({ code, verifier, for: 'su' }))?.status).toBe(401)
  })

  test('refuses a site it was not given to', async () => {
    const { code, verifier } = await pass()
    expect((await redeem({ code, verifier, for: 'dt' }))?.status).toBe(401)
  })

  test('refuses an expired pass', async () => {
    const { code, verifier } = await pass()
    clock += PASS_MS
    expect((await redeem({ code, verifier, for: 'su' }))?.status).toBe(401)
  })

  test('refuses a pass whose account has gone', async () => {
    const { code, verifier } = await pass()
    ;(kith.sql as ReturnType<typeof testDatabase>).sqlite.run('delete from accounts')
    expect((await redeem({ code, verifier, for: 'su' }))?.status).toBe(401)
  })

  test('answers 400 for a body that is not one', async () => {
    expect((await redeem({ code: 'x' }))?.status).toBe(400)
  })
})

describe('coming back', () => {
  test('a state that is not the cookie’s signs nobody in', async () => {
    const kithSession = await signedInOnKith()
    const leave = await answer(su, `${SU}/auth/hand-off/?from=kith&to=/x`)
    const give = await answer(kith, location(leave), kithSession)
    const forged = new URL(location(give))
    forged.searchParams.set('state', 'T'.repeat(22))
    const back = await answer(
      su,
      forged.href,
      cookies(leave).find(c => c.startsWith('su_handoff_')) ?? ''
    )
    expect(location(back)).toBe('/')
    expect(cookieNamed(back, 'su_session')).toBe('')
    // The code is spent with Kith, with a verifier that matches nothing.
    expect(redeemed).toHaveLength(1)
    const late = await answer(
      su,
      location(give),
      cookies(leave).find(c => c.startsWith('su_handoff_')) ?? ''
    )
    expect(cookieNamed(late, 'su_session')).toBe('')
  })

  test('another browser’s code, with no hand-off cookie, signs nobody in and is spent', async () => {
    const kithSession = await signedInOnKith()
    const leave = await answer(su, `${SU}/auth/hand-off/?from=kith&to=/x`)
    const give = await answer(kith, location(leave), kithSession)
    const back = await answer(su, location(give))
    expect(cookieNamed(back, 'su_session')).toBe('')
    // The browser that did start it, coming back with the same code, finds it spent.
    const late = await answer(
      su,
      location(give),
      cookies(leave).find(c => c.startsWith('su_handoff_')) ?? ''
    )
    expect(cookieNamed(late, 'su_session')).toBe('')
  })

  test('a sibling listed without its closing slash still works', async () => {
    const sites = { su: `${SU}/auth/hand-off`, kith: `${KITH}/auth/hand-off` }
    su = site('su', SU, { handOff: { self: 'su', sites, trusts: 'kith' } }).config
    kith = site('kith', KITH, { handOff: { self: 'kith', sites } }).config
    const kithSession = await signedInOnKith()
    const leave = await answer(su, `${SU}/auth/hand-off?from=kith&to=/x`)
    const give = await answer(kith, location(leave), kithSession)
    expect(new URL(location(give)).pathname).toBe('/auth/hand-off')
    const back = await answer(
      su,
      location(give),
      cookies(leave).find(c => c.startsWith('su_handoff_')) ?? ''
    )
    expect((await whoOnSu(cookieNamed(back, 'su_session')))?.person).toBe(WREN)
  })

  test('a sibling that refuses lands signed out', async () => {
    const kithSession = await signedInOnKith()
    const leave = await answer(su, `${SU}/auth/hand-off/?from=kith&to=/x`)
    const give = await answer(kith, location(leave), kithSession)
    clock += PASS_MS
    const back = await answer(
      su,
      location(give),
      cookies(leave).find(c => c.startsWith('su_handoff_')) ?? ''
    )
    expect(location(back)).toBe('/x')
    expect(cookieNamed(back, 'su_session')).toBe('')
  })

  describe('the failed mark (`failedMark`), so the page can say so', () => {
    const mark = 'su_failed'
    beforeEach(() => {
      su = site('su', SU, { failedMark: `${mark}=1` }).config
    })

    test('a sibling that refuses marks the sign-in failed', async () => {
      const kithSession = await signedInOnKith()
      const leave = await answer(su, `${SU}/auth/hand-off/?from=kith&to=/x&sign-in=1`)
      const give = await answer(kith, location(leave), kithSession)
      clock += PASS_MS
      const back = await answer(
        su,
        location(give),
        cookies(leave).find(c => c.startsWith('su_handoff_')) ?? ''
      )
      expect(location(back)).toBe('/x')
      expect(cookieNamed(back, mark)).toBe(`${mark}=1`)
    })

    test('a plain link that goes wrong only lands, unmarked', async () => {
      const kithSession = await signedInOnKith()
      const leave = await answer(su, `${SU}/auth/hand-off/?from=kith&to=/x`)
      const give = await answer(kith, location(leave), kithSession)
      clock += PASS_MS
      const refused = await answer(
        su,
        location(give),
        cookies(leave).find(c => c.startsWith('su_handoff_')) ?? ''
      )
      expect(location(refused)).toBe('/x')
      expect(cookieNamed(refused, mark)).toBe('')
      const lost = await answer(su, location(give))
      expect(cookieNamed(lost, mark)).toBe('')
    })

    test('a button’s lost hand-off cookie marks it failed', async () => {
      const kithSession = await signedInOnKith()
      const leave = await answer(su, `${SU}/auth/hand-off/?from=kith&to=/x&sign-in=1`)
      const give = await answer(kith, location(leave), kithSession)
      const back = await answer(su, location(give))
      expect(cookieNamed(back, 'su_session')).toBe('')
      expect(cookieNamed(back, mark)).toBe(`${mark}=1`)
    })

    test('the button back signed out marks it failed; a plain link does not', async () => {
      const button = await answer(su, `${SU}/auth/hand-off/?from=kith&to=/x&sign-in=1`)
      const giveButton = await answer(kith, location(button))
      const backButton = await answer(
        su,
        location(giveButton),
        cookies(button).find(c => c.startsWith('su_handoff_')) ?? ''
      )
      expect(cookieNamed(backButton, mark)).toBe(`${mark}=1`)
      const { back } = await handedOff('')
      expect(cookieNamed(back, mark)).toBe('')
    })

    test('signed in, the mark is cleared', async () => {
      const { back } = await handedOff(await signedInOnKith())
      expect(cookieNamed(back, 'su_session')).not.toBe('')
      expect(cookieNamed(back, mark)).toBe(`${mark}=`)
    })
  })

  test('with claimWaiting, a first visit signs in with Discord instead', async () => {
    su = site('su', SU, { claimWaiting: true }).config
    const { back } = await handedOff(await signedInOnKith(), '/x')
    expect(location(back)).toBe(`${AUTH_PATHS.signIn}?to=%2Fx`)
    expect(cookieNamed(back, 'su_session')).toBe('')
  })

  describe('with claimWaiting and a username from the central site', () => {
    const named = { usernameOf: async (id: string) => (id === WREN ? 'Wren' : null) }

    test('what was made ahead for them is theirs at once, with no second Discord sign-in', async () => {
      su = site('su', SU, { claimWaiting: true }).config
      kith = site('kith', KITH, { handOff: { self: 'kith', sites: SITES, ...named } }).config
      seedAccounts(su.sql as ReturnType<typeof testDatabase>, {
        accountId: 'su-ahead',
        discordId: waitingFor('wren')
      })
      const { back } = await handedOff(await signedInOnKith(), '/x')
      expect(location(back)).toBe('/x')
      const who = await whoOnSu(cookieNamed(back, 'su_session'))
      expect(who?.account).toBe('su-ahead')
      expect(who?.person).toBe(WREN)
    })

    test('an account the site makes for them at that moment is the one they get', async () => {
      for (const at of ['update', 'insert'] as const) {
        su = site('su', SU, { claimWaiting: true }).config
        kith = site('kith', KITH, { handOff: { self: 'kith', sites: SITES, ...named } }).config
        const sql = su.sql as ReturnType<typeof testDatabase>
        if (at === 'update')
          seedAccounts(sql, { accountId: 'ahead', discordId: waitingFor('wren') })
        const theirs = `made-at-${at}`
        // The site's own write lands just before the hand-off's.
        const before =
          <T extends 'first' | 'run'>(method: T) =>
          async (query: string, ...bindings: never[]) => {
            if (query.trimStart().startsWith(at) && query.includes('central_id') && at !== done) {
              done = at
              seedAccounts(sql, { accountId: theirs, discordId: WREN })
            }
            return (sql[method] as (q: string, ...b: never[]) => Promise<never>)(query, ...bindings)
          }
        let done = ''
        su.sql = { ...sql, first: before('first') as never, run: before('run') as never }
        const { back } = await handedOff(await signedInOnKith(), '/x')
        su.sql = sql
        expect((await whoOnSu(cookieNamed(back, 'su_session')))?.account).toBe(theirs)
      }
    })

    test('with nothing made ahead, a new account is opened at once', async () => {
      su = site('su', SU, { claimWaiting: true }).config
      kith = site('kith', KITH, { handOff: { self: 'kith', sites: SITES, ...named } }).config
      const { back } = await handedOff(await signedInOnKith(), '/x')
      expect(location(back)).toBe('/x')
      expect((await whoOnSu(cookieNamed(back, 'su_session')))?.person).toBe(WREN)
    })
  })

  test('with claimWaiting, an account it already has is signed in', async () => {
    su = site('su', SU, { claimWaiting: true }).config
    seedAccounts(su.sql as ReturnType<typeof testDatabase>, {
      accountId: 'su-wren',
      discordId: WREN
    })
    const { back } = await handedOff(await signedInOnKith(), '/x')
    expect((await whoOnSu(cookieNamed(back, 'su_session')))?.account).toBe('su-wren')
  })
})

describe('tying accounts', () => {
  const suDb = () => su.sql as ReturnType<typeof testDatabase>
  const central = (accountId: string) =>
    suDb().sqlite.query('select central_id from accounts where account_id = ?').get(accountId) as {
      central_id: string | null
    } | null

  test('the account a Discord id already signs in to is tied, and keeps its data', async () => {
    seedAccounts(suDb(), { accountId: 'su-wren', discordId: WREN, name: 'Wren of SU' })
    const { back } = await handedOff(await signedInOnKith())
    expect((await whoOnSu(cookieNamed(back, 'su_session')))?.account).toBe('su-wren')
    expect(central('su-wren')?.central_id).toBe('kith:kith-wren')
  })

  test('an account here with that Discord attached is reached by Discord sign-in, never tied', async () => {
    su = site('su', SU, {
      sql: testDatabase({
        sql: [SIGN_IN_SQL, HAND_OFF_SQL, HAND_OFF_TIE_SQL, PASSWORD_SIGN_IN_SQL, LINKED_DISCORD_SQL]
      }),
      password: { site: 'SU' }
    }).config
    seedAccounts(suDb(), { accountId: 'su-mail', discordId: '', name: 'Wren by mail' })
    suDb().sqlite.run(
      "update accounts set discord_id = null, linked_discord_id = ? where account_id = 'su-mail'",
      [WREN]
    )
    const { back } = await handedOff(await signedInOnKith())
    expect(location(back)).toStartWith(AUTH_PATHS.signIn)
    expect(cookieNamed(back, 'su_session')).toBe('')
    expect(central('su-mail')?.central_id).toBeNull()
    const count = suDb().sqlite.query('select count(*) as n from accounts').get() as { n: number }
    expect(count.n).toBe(1)
  })

  test('a blank name from the sibling never wipes the saved one', async () => {
    seedAccounts(suDb(), { accountId: 'su-wren', discordId: WREN, name: 'Wren of SU' })
    seedAccounts(kith.sql as ReturnType<typeof testDatabase>, {
      accountId: 'kith-wren',
      discordId: WREN
    })
    const session = `kith_session=${await openSession(kith.sql, 'kith-wren', clock)}`
    const { back } = await handedOff(session)
    expect((await whoOnSu(cookieNamed(back, 'su_session')))?.name).toBe('Wren of SU')
  })

  test('a Kith account with no Discord gets a new account here, tied to it', async () => {
    seedAccounts(kith.sql as ReturnType<typeof testDatabase>, {
      accountId: 'kith-mail',
      discordId: ''
    })
    ;(kith.sql as ReturnType<typeof testDatabase>).sqlite.run(
      "update accounts set discord_id = null where account_id = 'kith-mail'"
    )
    const session = `kith_session=${await openSession(kith.sql, 'kith-mail', clock)}`
    const first = await whoOnSu(cookieNamed((await handedOff(session)).back, 'su_session'))
    expect(first).not.toBeNull()
    expect(central(first?.account ?? '')?.central_id).toBe('kith:kith-mail')
    const again = await whoOnSu(cookieNamed((await handedOff(session)).back, 'su_session'))
    expect(again?.account).toBe(first?.account ?? 'missing')
  })

  test('a Discord id whose account here is tied to an older account moves the tie', async () => {
    seedAccounts(suDb(), { accountId: 'su-wren', discordId: WREN })
    suDb().sqlite.run("update accounts set central_id = 'kith:deleted-wren'")
    const { back } = await handedOff(await signedInOnKith())
    expect((await whoOnSu(cookieNamed(back, 'su_session')))?.account).toBe('su-wren')
    expect(central('su-wren')?.central_id).toBe('kith:kith-wren')
  })

  test('a tied account with no Discord keeps its name to the rooms when Kith gains one', async () => {
    seedAccounts(kith.sql as ReturnType<typeof testDatabase>, {
      accountId: 'kith-mail',
      discordId: ''
    })
    const kithDb = kith.sql as ReturnType<typeof testDatabase>
    kithDb.sqlite.run("update accounts set discord_id = null where account_id = 'kith-mail'")
    const session = `kith_session=${await openSession(kith.sql, 'kith-mail', clock)}`
    const first = await whoOnSu(cookieNamed((await handedOff(session)).back, 'su_session'))
    // Kith's own name for the person, so they are one and the same on both.
    expect(first?.person).toBe('account:kith-mail')
    kithDb.sqlite.run(`update accounts set discord_id = '${WREN}' where account_id = 'kith-mail'`)
    const later = await whoOnSu(cookieNamed((await handedOff(session)).back, 'su_session'))
    expect(later?.account).toBe(first?.account ?? 'missing')
    expect(later?.person).toBe('account:kith-mail')
  })

  test('a site that has not turned on central names keeps its own name for a tied account', async () => {
    su = { ...su, handOff: { self: 'su', sites: SITES, trusts: 'kith' } }
    const kithDb = kith.sql as ReturnType<typeof testDatabase>
    seedAccounts(kithDb, { accountId: 'kith-mail', discordId: '' })
    kithDb.sqlite.run("update accounts set discord_id = null where account_id = 'kith-mail'")
    const session = `kith_session=${await openSession(kith.sql, 'kith-mail', clock)}`
    const who = await whoOnSu(cookieNamed((await handedOff(session)).back, 'su_session'))
    expect(who?.person).toBe(`account:${who?.account}`)
  })

  test('an account made ahead for a person without Discord is the one their first hand-off signs in to', async () => {
    const kithDb = kith.sql as ReturnType<typeof testDatabase>
    seedAccounts(kithDb, { accountId: 'kith-mail', discordId: '' })
    kithDb.sqlite.run("update accounts set discord_id = null where account_id = 'kith-mail'")
    const ahead = await accountForPerson(
      suDb(),
      'account:kith-mail',
      { name: 'Mail', avatarUrl: null },
      clock,
      ON
    )
    expect(ahead.person).toBe('account:kith-mail')
    expect(central(ahead.accountId)?.central_id).toBe('kith:kith-mail')
    expect(
      await accountForPerson(
        suDb(),
        'account:kith-mail',
        { name: null, avatarUrl: null },
        clock,
        ON
      )
    ).toEqual(ahead)
    const session = `kith_session=${await openSession(kith.sql, 'kith-mail', clock)}`
    const who = await whoOnSu(cookieNamed((await handedOff(session)).back, 'su_session'))
    expect(who?.account).toBe(ahead.accountId)
    expect(who?.person).toBe('account:kith-mail')
  })

  test('a person Kith now names by Discord is found here by their older name', async () => {
    const ahead = await accountForPerson(
      suDb(),
      'account:kith-mail',
      { name: 'Mail', avatarUrl: null },
      clock,
      ON
    )
    // Kith's name first (the Discord they attached there), then the one this site knows.
    expect(
      await accountForPerson(
        suDb(),
        [WREN, 'account:kith-mail'],
        { name: null, avatarUrl: null },
        clock,
        ON
      )
    ).toEqual(ahead)
    expect(await accountIdOfPerson(suDb(), [WREN, 'account:kith-mail'], ON)).toBe(ahead.accountId)
    // None known: made under Kith's name.
    const made = await accountForPerson(suDb(), [WREN], { name: null, avatarUrl: null }, clock, ON)
    expect(made.person).toBe(WREN)
    await expect(
      accountForPerson(suDb(), ['test:abc'], { name: null, avatarUrl: null }, clock, ON)
    ).rejects.toThrow()
  })

  test('a person is found by the name the rooms know them by', async () => {
    seedAccounts(suDb(), { accountId: 'su-wren', discordId: WREN })
    seedAccounts(suDb(), { accountId: 'su-tied', discordId: 'x1' })
    seedAccounts(suDb(), { accountId: 'su-own', discordId: 'x2' })
    suDb().sqlite.run(
      "update accounts set discord_id = null, central_id = case account_id when 'su-tied' then 'kith:k1' end where account_id <> 'su-wren'"
    )
    expect(await accountIdOfPerson(suDb(), WREN, ON)).toBe('su-wren')
    expect(await accountIdOfPerson(suDb(), 'account:k1', ON)).toBe('su-tied')
    expect(await accountIdOfPerson(suDb(), 'account:su-own', ON)).toBe('su-own')
    // A tied account is named by Kith's id, never its own.
    expect(await accountIdOfPerson(suDb(), 'account:su-tied', ON)).toBeNull()
    expect(await accountIdOfPerson(suDb(), 'account:', ON)).toBeNull()
    expect(await accountIdOfPerson(suDb(), 'account:nobody', ON)).toBeNull()
    expect(await accountIdOfPerson(suDb(), [], ON)).toBeNull()
    // Both known: the tie, where their hand-off lands, before the Discord id.
    expect(await accountIdOfPerson(suDb(), [WREN, 'account:k1'], ON)).toBe('su-tied')
    // Only for a site whose sign-in names people the same way.
    expect(accountIdOfPerson(suDb(), WREN, { trusts: 'kith' })).rejects.toThrow('centralNames')
  })

  test('an account made ahead under a Discord username is theirs', async () => {
    seedAccounts(suDb(), { accountId: 'su-ahead', discordId: waitingFor('rook') })
    const found = await accountForPerson(
      suDb(),
      WREN,
      { name: null, avatarUrl: null, username: 'Rook' },
      clock,
      ON
    )
    expect(found).toEqual({ accountId: 'su-ahead', person: WREN })
    // Claimed: found by the Discord id alone from now on.
    expect(await accountIdOfPerson(suDb(), WREN, ON)).toBe('su-ahead')
  })

  test('a tie that names an account without Discord stays, though Kith gains a Discord another account here has', async () => {
    seedAccounts(kith.sql as ReturnType<typeof testDatabase>, {
      accountId: 'kith-mail',
      discordId: ''
    })
    const kithDb = kith.sql as ReturnType<typeof testDatabase>
    kithDb.sqlite.run("update accounts set discord_id = null where account_id = 'kith-mail'")
    const session = `kith_session=${await openSession(kith.sql, 'kith-mail', clock)}`
    const first = await whoOnSu(cookieNamed((await handedOff(session)).back, 'su_session'))
    seedAccounts(suDb(), { accountId: 'su-wren', discordId: WREN })
    kithDb.sqlite.run(`update accounts set discord_id = '${WREN}' where account_id = 'kith-mail'`)
    const later = await whoOnSu(cookieNamed((await handedOff(session)).back, 'su_session'))
    // What the first account saved, under account:kith-mail, keeps its owner.
    expect(later?.account).toBe(first?.account ?? 'missing')
    expect(later?.person).toBe('account:kith-mail')
    expect(central(first?.account ?? '')?.central_id).toBe('kith:kith-mail')
    expect(central('su-wren')?.central_id).toBeNull()
  })
})

describe('trust', () => {
  test('a site takes hand-offs only from the sibling it trusts', async () => {
    const kithSession = await signedInOnKith()
    // Kith lists SU but trusts nobody: a link from SU never asks SU.
    const res = await answer(kith, `${KITH}/auth/hand-off/?from=su&to=/x`, '')
    expect(location(res)).toBe('/x')
    expect(cookies(res)).toEqual([])
    expect(kithSession).not.toBe('')
  })

  test('http://localhost is a sibling only while this site is on localhost', async () => {
    const sites = { kith: 'http://localhost:8787/auth/hand-off/' }
    su = site('su', SU, { handOff: { self: 'su', sites, trusts: 'kith' } }).config
    const res = await answer(su, `${SU}/auth/hand-off/?from=kith&to=/x`)
    expect(location(res)).toBe('/x')
    const local = await answer(su, 'http://localhost:4321/auth/hand-off/?from=kith&to=/x')
    expect(location(local)).toStartWith('http://localhost:8787/auth/hand-off/?for=su')
  })

  test('a name too long or an avatar that is not https is not saved', async () => {
    seedAccounts(kith.sql as ReturnType<typeof testDatabase>, {
      accountId: 'kith-wren',
      discordId: WREN,
      name: 'x'.repeat(101)
    })
    ;(kith.sql as ReturnType<typeof testDatabase>).sqlite.run(
      "update accounts set avatar_url = 'javascript:alert(1)'"
    )
    const session = `kith_session=${await openSession(kith.sql, 'kith-wren', clock)}`
    const who = await whoOnSu(cookieNamed((await handedOff(session)).back, 'su_session'))
    expect(who?.name).toBeNull()
    expect(who?.avatarUrl).toBeNull()
  })
})

describe('a site that takes hand-offs', () => {
  test('gives none: neither step of giving is answered', async () => {
    const give = await answer(
      su,
      `${SU}/auth/hand-off/?for=kith&state=${'S'.repeat(22)}&challenge=${'a'.repeat(64)}`
    )
    expect(give.status).toBe(404)
    const redeem = await createAuth(su).handle(
      new Request(`${SU}/auth/hand-off/`, { method: 'POST', body: '{}' })
    )
    expect(redeem?.status).toBe(404)
  })
})

describe('turned off', () => {
  test('a site without handOff answers nothing there', async () => {
    const plain = { ...su, handOff: undefined }
    const res = await createAuth(plain).handle(new Request(`${SU}/auth/hand-off/?from=kith`))
    expect(res).toBeNull()
  })
})

describe('email accounts', () => {
  const post = (c: AuthConfig, path: string, body: unknown, cookie = '') =>
    createAuth(c).handle(
      new Request(`${KITH}${path}`, {
        method: 'POST',
        headers: { origin: KITH, 'content-type': 'application/json', cookie },
        body: JSON.stringify(body)
      })
    )
  const withPassword = () => {
    kith = site('kith', KITH, {
      sql: testDatabase({
        sql: [SIGN_IN_SQL, HAND_OFF_SQL, HAND_OFF_TIE_SQL, PASSWORD_SIGN_IN_SQL]
      }),
      password: { site: 'Kith' }
    }).config
  }
  async function signUp(): Promise<{ session: string; account: string }> {
    const res = await post(kith, AUTH_PATHS.signUp ?? '', {
      email: 'wren@example.com',
      password: 'correct horse',
      name: 'Wren'
    })
    if (res === null) throw new Error('no answer')
    const session = cookieNamed(res, 'kith_session')
    const who = await createAuth(kith).handle(
      new Request(`${KITH}${AUTH_PATHS.session}`, { headers: { cookie: session } })
    )
    if (who === null) throw new Error('no session answer')
    return { session, account: ((await who.json()) as SessionAnswer).account }
  }

  test('an unconfirmed address is not carried on; a confirmed one is', async () => {
    withPassword()
    const { session, account } = await signUp()
    const before = await handedOff(session)
    expect(new URL(location(before.give)).searchParams.get('none')).toBe('1')
    expect(cookieNamed(before.back, 'su_session')).toBe('')
    await markVerified(kith.sql, 'accounts', account, clock)
    const after = await handedOff(session)
    const who = await whoOnSu(cookieNamed(after.back, 'su_session'))
    expect(who?.person).toMatch(/^account:/)
  })

  test('a password reset spends the passes not yet redeemed', async () => {
    withPassword()
    const { session, account } = await signUp()
    await markVerified(kith.sql, 'accounts', account, clock)
    const leave = await answer(su, `${SU}/auth/hand-off/?from=kith&to=/x`)
    const handOff = cookies(leave).find(c => c.startsWith('su_handoff_')) ?? ''
    const give = await answer(kith, location(leave), session)
    const token = await openLink(kith.sql, account, 'reset', clock)
    const reset = await post(kith, AUTH_PATHS.resetPassword ?? '', {
      token,
      password: 'a whole new one'
    })
    expect(reset?.status).toBe(200)
    const back = await answer(su, location(give), handOff)
    expect(cookieNamed(back, 'su_session')).toBe('')
  })

  test('a Discord only attached on Kith never ties, but routes to Discord sign-in where it is someone', async () => {
    kith = site('kith', KITH, {
      sql: testDatabase({
        sql: [SIGN_IN_SQL, HAND_OFF_SQL, HAND_OFF_TIE_SQL, PASSWORD_SIGN_IN_SQL, LINKED_DISCORD_SQL]
      }),
      password: { site: 'Kith' }
    }).config
    const { session, account } = await signUp()
    await markVerified(kith.sql, 'accounts', account, clock)
    ;(kith.sql as ReturnType<typeof testDatabase>).sqlite.run(
      'update accounts set linked_discord_id = ? where account_id = ?',
      [WREN, account]
    )
    seedAccounts(su.sql as ReturnType<typeof testDatabase>, {
      accountId: 'su-wren',
      discordId: WREN,
      name: 'Wren of SU'
    })
    const { back } = await handedOff(session)
    expect(location(back)).toStartWith(AUTH_PATHS.signIn)
    expect(cookieNamed(back, 'su_session')).toBe('')
    const tie = (su.sql as ReturnType<typeof testDatabase>).sqlite
      .query("select central_id from accounts where account_id = 'su-wren'")
      .get() as { central_id: string | null }
    expect(tie.central_id).toBeNull()

    // With an account of the email's here too, the Discord button still reaches the Discord's own.
    seedAccounts(su.sql as ReturnType<typeof testDatabase>, { accountId: 'su-mail', discordId: '' })
    ;(su.sql as ReturnType<typeof testDatabase>).sqlite.run(
      "update accounts set discord_id = null, central_id = ? where account_id = 'su-mail'",
      [`kith:${account}`]
    )
    const pressed = await handedOff(session, '/x', 'discord')
    expect(location(pressed.back)).toStartWith(AUTH_PATHS.signIn)
    const plain = await handedOff(session, '/x', 'here')
    expect((await whoOnSu(cookieNamed(plain.back, 'su_session')))?.account).toBe('su-mail')
  })

  test('an attached Discord nothing waits for here needs no Discord sign-in on a claimWaiting site', async () => {
    const usernameOf = async (id: string) => (id === WREN ? 'Wren' : null)
    kith = site('kith', KITH, {
      sql: testDatabase({
        sql: [SIGN_IN_SQL, HAND_OFF_SQL, HAND_OFF_TIE_SQL, PASSWORD_SIGN_IN_SQL, LINKED_DISCORD_SQL]
      }),
      password: { site: 'Kith' },
      handOff: { self: 'kith', sites: SITES, usernameOf }
    }).config
    const { session, account } = await signUp()
    await markVerified(kith.sql, 'accounts', account, clock)
    ;(kith.sql as ReturnType<typeof testDatabase>).sqlite.run(
      'update accounts set linked_discord_id = ? where account_id = ?',
      [WREN, account]
    )
    su = site('su', SU, { claimWaiting: true }).config
    const { back } = await handedOff(session, '/x')
    expect(location(back)).toBe('/x')
    const made = await whoOnSu(cookieNamed(back, 'su_session'))
    const row = (su.sql as ReturnType<typeof testDatabase>).sqlite
      .query('select central_id, discord_id from accounts where account_id = ?')
      .get(made?.account ?? '') as unknown
    // Tied to the account, never to the Discord.
    expect(row).toEqual({ central_id: `kith:${account}`, discord_id: null })

    // An account made ahead since is no reason to leave the one they have.
    seedAccounts(su.sql as ReturnType<typeof testDatabase>, {
      accountId: 'su-late',
      discordId: waitingFor('wren')
    })
    const pressed = await handedOff(session, '/x', 'discord')
    expect((await whoOnSu(cookieNamed(pressed.back, 'su_session')))?.account).toBe(made?.account)

    // Something made ahead under that username is claimed by signing in with it.
    su = site('su', SU, { claimWaiting: true }).config
    seedAccounts(su.sql as ReturnType<typeof testDatabase>, {
      accountId: 'su-ahead',
      discordId: waitingFor('wren')
    })
    const waiting = await handedOff(session, '/x')
    expect(location(waiting.back)).toStartWith(AUTH_PATHS.signIn)
    // A site with no Discord sign-in never sends them back signed out for it.
    const { discord: _none, ...plain } = su
    su = plain
    const landed = await handedOff(session, '/x')
    expect(cookieNamed(landed.back, 'su_session')).not.toBe('')
  })
})

describe('a new password on a site that takes hand-offs', () => {
  test('keeps the tie, which only a Discord the account was born with makes', async () => {
    su = site('su', SU, {
      sql: testDatabase({
        sql: [SIGN_IN_SQL, HAND_OFF_SQL, HAND_OFF_TIE_SQL, PASSWORD_SIGN_IN_SQL, LINKED_DISCORD_SQL]
      }),
      password: { site: 'SU' }
    }).config
    const db = su.sql as ReturnType<typeof testDatabase>
    seedAccounts(db, { accountId: 'su-mail', discordId: '', name: 'Wren by mail' })
    db.sqlite.run(
      "update accounts set discord_id = null, password_email = 'wren@example.com', central_id = 'kith:kith-wren' where account_id = 'su-mail'"
    )
    const token = await openLink(su.sql, 'su-mail', 'reset', clock)
    const reset = await createAuth(su).handle(
      new Request(`${SU}${AUTH_PATHS.resetPassword}`, {
        method: 'POST',
        headers: { origin: SU, 'content-type': 'application/json' },
        body: JSON.stringify({ token, password: 'a whole new one' })
      })
    )
    expect(reset?.status).toBe(200)
    const tie = db.sqlite
      .query("select central_id from accounts where account_id = 'su-mail'")
      .get() as {
      central_id: string | null
    }
    expect(tie.central_id).toBe('kith:kith-wren')
  })

  test('an attached Discord brings no new account through a hand-off after it', async () => {
    su = site('su', SU, {
      sql: testDatabase({
        sql: [SIGN_IN_SQL, HAND_OFF_SQL, HAND_OFF_TIE_SQL, PASSWORD_SIGN_IN_SQL, LINKED_DISCORD_SQL]
      }),
      password: { site: 'SU' }
    }).config
    const db = su.sql as ReturnType<typeof testDatabase>
    seedAccounts(db, { accountId: 'su-mail', discordId: '', name: 'Wren by mail' })
    db.sqlite.run(
      "update accounts set discord_id = null, password_email = 'wren@example.com', email_verified_at = 1, linked_discord_id = ? where account_id = 'su-mail'",
      [WREN]
    )
    const token = await openLink(su.sql, 'su-mail', 'reset', clock)
    await createAuth(su).handle(
      new Request(`${SU}${AUTH_PATHS.resetPassword}`, {
        method: 'POST',
        headers: { origin: SU, 'content-type': 'application/json' },
        body: JSON.stringify({ token, password: 'a whole new one' })
      })
    )
    const { back } = await handedOff(await signedInOnKith())
    expect(location(back)).toStartWith(AUTH_PATHS.signIn)
    const count = db.sqlite.query('select count(*) as n from accounts').get() as { n: number }
    expect(count.n).toBe(1)
  })

  test('an account made ahead finds the account a Discord is attached to, after a new password too', async () => {
    su = site('su', SU, {
      sql: testDatabase({
        sql: [SIGN_IN_SQL, HAND_OFF_SQL, HAND_OFF_TIE_SQL, PASSWORD_SIGN_IN_SQL, LINKED_DISCORD_SQL]
      }),
      password: { site: 'SU' }
    }).config
    const db = su.sql as ReturnType<typeof testDatabase>
    seedAccounts(db, { accountId: 'su-mail', discordId: '', name: 'Wren by mail' })
    db.sqlite.run(
      "update accounts set discord_id = null, password_email = 'wren@example.com', email_verified_at = 1, linked_discord_id = ? where account_id = 'su-mail'",
      [WREN]
    )
    const none = { name: null, avatarUrl: null }
    expect((await accountForPerson(db, WREN, none, clock, ON)).accountId).toBe('su-mail')
    const token = await openLink(su.sql, 'su-mail', 'reset', clock)
    await createAuth(su).handle(
      new Request(`${SU}${AUTH_PATHS.resetPassword}`, {
        method: 'POST',
        headers: { origin: SU, 'content-type': 'application/json' },
        body: JSON.stringify({ token, password: 'a whole new one' })
      })
    )
    expect((await accountForPerson(db, WREN, none, clock, ON)).accountId).toBe('su-mail')
    const count = db.sqlite.query('select count(*) as n from accounts').get() as { n: number }
    expect(count.n).toBe(1)
  })
})
