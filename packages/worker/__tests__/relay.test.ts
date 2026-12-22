import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { AuthConfig, AuthMail, RelayRoute, SessionAnswer } from '../src/auth'
import { AUTH_PATHS, createAuth, openSession, RELAY_CALLER_HEADER } from '../src/auth'
import {
  HAND_OFF_SQL,
  HAND_OFF_TIE_SQL,
  LINKED_DISCORD_SQL,
  PASSWORD_SIGN_IN_SQL,
  SIGN_IN_SQL
} from '../src/d1'
import { testDatabase } from '../src/d1/testing'

/**
 * A game site (`su`) that signs in on its own page, relaying email sign-in to
 * the central site (`kith`) over a service binding, as `HandOffConfig.relay`.
 */
const SU = 'https://su.example'
const KITH = 'https://kith.example'
const SITES = { su: `${SU}/auth/hand-off/`, kith: `${KITH}/auth/hand-off/` }

let clock: number
let sent: AuthMail[]
let su: AuthConfig
let kith: AuthConfig
/** What reached the central site's relay, as the binding carried it. */
let relayed: Request[]

const kithDb = () =>
  testDatabase({
    sql: [SIGN_IN_SQL, HAND_OFF_SQL, PASSWORD_SIGN_IN_SQL, LINKED_DISCORD_SQL]
  })

/** The binding: `KithGateway` passes the site's name, never the request's. */
const binding = (site = 'su') => ({
  async fetch(request: Request): Promise<Response> {
    relayed.push(request.clone())
    const waiting: Promise<unknown>[] = []
    const res = await createAuth(kith).relay(request, {
      site,
      ctx: { waitUntil: p => void waiting.push(p) }
    })
    await Promise.all(waiting)
    return res
  }
})

beforeEach(() => {
  clock = 1_800_000_000_000
  sent = []
  relayed = []
  kith = {
    sql: kithDb(),
    cookiePrefix: 'kith',
    frontDoor: '/',
    handOff: { self: 'kith', sites: SITES, siteNames: { su: 'SalvageUnion.io' } },
    password: { site: 'Kith.town', mail: async mail => void sent.push(mail) },
    google: { clientId: 'g', clientSecret: 's' },
    now: () => clock
  }
  su = {
    sql: testDatabase({ sql: [SIGN_IN_SQL, HAND_OFF_SQL, HAND_OFF_TIE_SQL] }),
    cookiePrefix: 'su',
    frontDoor: '/',
    handOff: {
      self: 'su',
      sites: SITES,
      trusts: 'kith',
      centralNames: true,
      ownSignIn: '/sign-in/',
      relay: binding()
    },
    now: () => clock
  }
  // The site's Worker redeems the pass at the central site's hand-off.
  spyOn(globalThis, 'fetch').mockImplementation((async (
    input: string | URL | Request,
    init?: RequestInit
  ) => {
    const request = new Request(input instanceof Request ? input.url : String(input), init)
    if (!request.url.startsWith(KITH)) return new Response('unexpected', { status: 500 })
    return (await createAuth(kith).handle(request)) ?? new Response('none', { status: 404 })
  }) as unknown as typeof fetch)
  spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  ;(globalThis.fetch as unknown as { mockRestore(): void }).mockRestore()
  ;(console.error as unknown as { mockRestore(): void }).mockRestore()
})

/** A POST from SU's own sign-in page. */
async function onSu(route: RelayRoute, body: unknown, origin = SU): Promise<Response> {
  const res = await createAuth(su).handle(
    new Request(`${SU}/auth/relay/${route}/`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
      body: JSON.stringify(body)
    })
  )
  if (res === null) throw new Error(`no answer for ${route}`)
  return res
}

const linkIn = (mail: AuthMail | undefined): URL =>
  new URL(mail?.text.match(/https:\S+/)?.[0] ?? 'https://x.invalid')

const sessionOf = (res: Response): string =>
  res.headers
    .getSetCookie()
    .map(c => c.split(';')[0] ?? '')
    .find(c => c.startsWith('su_session=')) ?? ''

async function whoOnSu(cookie: string): Promise<SessionAnswer | null> {
  const res = await createAuth(su).handle(
    new Request(`${SU}${AUTH_PATHS.session}`, { headers: { cookie } })
  )
  return res?.status === 200 ? ((await res.json()) as SessionAnswer) : null
}

const WREN = { email: 'wren@example.com', password: 'correct horse battery', name: 'Wren' }

/** Signed up through SU, and the confirm link's token. */
async function signedUp(): Promise<string> {
  const res = await onSu('sign-up', WREN)
  expect(res.status).toBe(202)
  return linkIn(sent.at(-1)).searchParams.get('token') ?? ''
}

describe('signing up on a game site', () => {
  test('makes a Kith account, signs in nowhere yet, and mails a link to the site’s own page', async () => {
    const res = await onSu('sign-up', WREN)
    expect(res.status).toBe(202)
    expect(((await res.json()) as { message: string }).message).toContain('Check your email')
    expect(sessionOf(res)).toBe('')
    const link = linkIn(sent[0])
    expect(link.origin).toBe(SU)
    expect(link.pathname).toBe('/sign-in/')
    expect(link.searchParams.get('token')).not.toBe('')
    expect(link.searchParams.get('to')).toBeNull()
    // The password and the visitor's address crossed.
    const crossed = (await relayed[0]?.json()) as Record<string, unknown>
    expect(crossed.email).toBe(WREN.email)
    expect(relayed[0]?.headers.get(RELAY_CALLER_HEADER)).toBe('203.0.113.9')
  })

  test('the emailed link remembers where they were going, and only on this site', async () => {
    await onSu('sign-up', { ...WREN, to: '/build/#/join/abc' })
    expect(linkIn(sent.at(-1)).searchParams.get('to')).toBe('/build/#/join/abc')
    await onSu('forgot', { email: WREN.email, to: '/build/#/join/abc' })
    expect(linkIn(sent.at(-1)).searchParams.get('to')).toBe('/build/#/join/abc')
    // Asked for while confirming an email: past that page, whose token stays in its own tab.
    await onSu('forgot', { email: WREN.email, to: '/verify-email/?to=%2Finvite%2Fabc' })
    expect(linkIn(sent.at(-1)).searchParams.get('to')).toBe('/invite/abc')
    // Nor into a hand-off half done, which another browser cannot finish.
    for (const [email, to] of [
      ['two@example.com', '//evil.example/'],
      ['three@example.com', '/auth/hand-off/?for=x&state=y']
    ]) {
      await onSu('sign-up', { ...WREN, email, to })
      expect(linkIn(sent.at(-1)).searchParams.get('to')).toBeNull()
    }
  })

  test('the email names the game site, and says who keeps the account', async () => {
    await onSu('sign-up', WREN)
    expect(sent.at(-1)?.subject).toBe('Confirm your email for SalvageUnion.io')
    expect(sent.at(-1)?.text).toContain('Kith.town keeps the sign-in for SalvageUnion.io')
    expect(sent.at(-1)?.text).toContain('If you didn’t make an account on SalvageUnion.io')
  })

  test('an address already in use says so', async () => {
    await signedUp()
    expect((await onSu('sign-up', WREN)).status).toBe(409)
  })
})

describe('signing in on a game site', () => {
  test('waits for the address to be confirmed', async () => {
    await signedUp()
    const res = await onSu('sign-in', { email: WREN.email, password: WREN.password })
    expect(res.status).toBe(403)
    expect(sessionOf(res)).toBe('')
  })

  test('with the confirm link held, confirms the address and signs in here, tied to Kith', async () => {
    const token = await signedUp()
    const res = await onSu('sign-in', {
      email: WREN.email,
      password: WREN.password,
      confirm: token,
      to: '/build/'
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ to: '/build/' })
    const who = await whoOnSu(sessionOf(res))
    expect(who?.name).toBe('Wren')
    // Confirmed: the next sign-in needs no link.
    const again = await onSu('sign-in', { email: WREN.email, password: WREN.password })
    expect(again.status).toBe(200)
    expect((await whoOnSu(sessionOf(again)))?.account).toBe(who?.account ?? 'none')
  })

  test('a wrong password says only that, and signs nobody in', async () => {
    await signedUp()
    const res = await onSu('sign-in', { email: WREN.email, password: 'not the password' })
    expect(res.status).toBe(401)
    expect(sessionOf(res)).toBe('')
  })

  test('another account’s confirm link confirms nothing', async () => {
    const token = await signedUp()
    await onSu('sign-up', { ...WREN, email: 'other@example.com' })
    const res = await onSu('sign-in', {
      email: 'other@example.com',
      password: WREN.password,
      confirm: token
    })
    expect(res.status).toBe(403)
  })

  test('only from the site’s own page', async () => {
    const token = await signedUp()
    const res = await onSu(
      'sign-in',
      { email: WREN.email, password: WREN.password, confirm: token },
      'https://elsewhere.example'
    )
    expect(res.status).toBe(403)
    expect(relayed).toHaveLength(1)
  })
})

describe('a forgotten password on a game site', () => {
  test('mails a reset link to the site’s page, and resetting there signs in here', async () => {
    await signedUp()
    expect((await onSu('forgot', { email: WREN.email })).status).toBe(204)
    const link = linkIn(sent.at(-1))
    expect(`${link.origin}${link.pathname}`).toBe(`${SU}/reset-password/`)
    const res = await onSu('reset', {
      token: link.searchParams.get('token'),
      password: 'a brand new password'
    })
    expect(res.status).toBe(200)
    expect((await whoOnSu(sessionOf(res)))?.name).toBe('Wren')
  })
})

describe('the central site’s relay', () => {
  test('answers only a site it lists', async () => {
    su = { ...su, handOff: { ...su.handOff!, relay: binding('elsewhere') } }
    expect((await onSu('sign-up', WREN)).status).toBe(404)
    expect(sent).toHaveLength(0)
  })

  test('gives a pass only for a challenge', async () => {
    const res = await createAuth(kith).relay(
      new Request('https://kith.internal/auth/relay/sign-in/', {
        method: 'POST',
        body: JSON.stringify({ email: WREN.email, password: WREN.password })
      }),
      { site: 'su' }
    )
    expect(res.status).toBe(400)
  })
})

describe('the Sign in button on a game site', () => {
  const leave = (ask: string) =>
    createAuth(su).handle(new Request(`${SU}/auth/hand-off/?from=kith&to=/build/&sign-in=${ask}`))

  test('asks Kith only whether the visitor is signed in there', async () => {
    const res = await leave('1')
    expect(new URL(res?.headers.get('location') ?? '').searchParams.get('sign-in')).toBe('here')
  })

  test('signed out on Kith, lands on the site’s own sign-in page, no failure shown', async () => {
    const out = await leave('1')
    const handOff = (out?.headers.getSetCookie() ?? [])[0]?.split(';')[0] ?? ''
    const give = await createAuth(kith).handle(new Request(out?.headers.get('location') ?? ''))
    const back = await createAuth(su).handle(
      new Request(give?.headers.get('location') ?? '', { headers: { cookie: handOff } })
    )
    const at = new URL(back?.headers.get('location') ?? '', SU)
    expect(at.pathname).toBe('/sign-in/')
    expect(at.searchParams.get('to')).toBe('/build/')
    expect(back?.headers.getSetCookie().some(c => c.startsWith('su_session='))).toBe(false)
  })

  test('signed in on Kith, signs in here at once', async () => {
    const token = await signedUp()
    await onSu('sign-in', { email: WREN.email, password: WREN.password, confirm: token })
    const account = (await kith.sql.first<{ account_id: string }>(
      'select account_id from accounts'
    )) ?? { account_id: '' }
    const kithSession = `kith_session=${await openSession(kith.sql, account.account_id, clock)}`
    const out = await leave('1')
    const handOff = (out?.headers.getSetCookie() ?? [])[0]?.split(';')[0] ?? ''
    const give = await createAuth(kith).handle(
      new Request(out?.headers.get('location') ?? '', { headers: { cookie: kithSession } })
    )
    const back = await createAuth(su).handle(
      new Request(give?.headers.get('location') ?? '', { headers: { cookie: handOff } })
    )
    expect(back?.headers.get('location')).toBe('/build/')
    expect(back?.headers.getSetCookie().some(c => c.startsWith('su_session='))).toBe(true)
  })

  test('Continue with Google goes straight to Google on Kith, and back to the hand-off once', async () => {
    const out = await leave('google')
    const giveAt = new URL(out?.headers.get('location') ?? '')
    expect(giveAt.searchParams.get('sign-in')).toBe('google')
    const give = await createAuth(kith).handle(new Request(giveAt))
    const provider = new URL(give?.headers.get('location') ?? '', KITH)
    expect(provider.pathname).toBe(AUTH_PATHS.googleSignIn ?? '')
    const resume = new URL(provider.searchParams.get('to') ?? '', KITH)
    expect(resume.pathname).toBe('/auth/hand-off/')
    expect(resume.searchParams.get('tried')).toBe('1')
    // Still signed out when it comes back: to the site, never round again.
    const again = await createAuth(kith).handle(new Request(resume))
    expect(new URL(again?.headers.get('location') ?? '').origin).toBe(SU)
  })

  test('with no Google sign-in on Kith, Continue with Google comes straight back', async () => {
    kith = { ...kith, google: undefined }
    const out = await leave('google')
    const give = await createAuth(kith).handle(new Request(out?.headers.get('location') ?? ''))
    const back = new URL(give?.headers.get('location') ?? '')
    expect(back.origin).toBe(SU)
    expect(back.searchParams.get('none')).toBe('1')
  })
})
