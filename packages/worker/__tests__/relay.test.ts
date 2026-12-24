import { RELAY_CALLER_HEADER } from '../src/auth/auth-config'
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { AuthConfig, AuthMail, RelayRoute, SessionAnswer } from '../src/auth'
import { accountIdOfAttached, AUTH_PATHS, createAuth, openSession } from '../src/auth'
import {
  HAND_OFF_SQL,
  HAND_OFF_TIE_SQL,
  LINKED_DISCORD_SQL,
  PASSWORD_SIGN_IN_SQL,
  SIGN_IN_SQL
} from '../src/d1'
import { testDatabase } from '../src/d1/testing'
import { shortLimits } from './short-limits'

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
    failedMark: 'su_failed=1',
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

  test('a whole group on one connection can, though not without end', async () => {
    const statuses: number[] = []
    for (let i = 0; i < 21; i++)
      statuses.push((await onSu('sign-up', { ...WREN, email: `p${i}@example.com` })).status)
    expect(statuses.slice(0, 20)).toEqual(Array(20).fill(202))
    expect(statuses[20]).toBe(429)
  })

  test('an email that fails once is sent again', async () => {
    let tries = 0
    kith.password = {
      site: 'Kith.town',
      mail: async mail => {
        tries += 1
        if (tries === 1) throw new Error('mail is down')
        sent.push(mail)
      }
    }
    expect((await onSu('sign-up', WREN)).status).toBe(202)
    expect(sent).toHaveLength(1)
  })

  test('an email that cannot be sent is said so, and signing up again works', async () => {
    const working = kith.password
    kith.password = {
      site: 'Kith.town',
      mail: async () => {
        throw new Error('mail is down')
      }
    }
    const res = await onSu('sign-up', WREN)
    expect(res.status).toBe(503)
    expect(((await res.json()) as { errorMessage: string }).errorMessage).toContain(
      'couldn’t send the email'
    )
    kith.password = working
    expect((await onSu('sign-up', WREN)).status).toBe(202)
    expect(sent).toHaveLength(1)
  })

  const mailing = (mail: (mail: AuthMail) => Promise<void>) => {
    kith.password = { site: 'Kith.town', mail }
  }
  const accounts = () => kith.sql.all('select account_id from accounts')

  test('an email slow to go is not sent twice, nor its account taken away', async () => {
    let done = (): void => undefined
    let tries = 0
    mailing(() => {
      tries += 1
      return new Promise(resolve => {
        done = resolve
      })
    })
    const waiting: Promise<unknown>[] = []
    const relay = {
      fetch: (request: Request) =>
        createAuth(kith).relay(request, {
          site: 'su',
          ctx: { waitUntil: p => void waiting.push(p) }
        })
    }
    su = { ...su, handOff: { ...su.handOff!, relay } }
    const restore = shortLimits(ms => ms / 20)
    try {
      // Before the site stops waiting: the answer says to look for the email, which may yet come.
      const res = await onSu('sign-up', WREN)
      expect(res.status).toBe(202)
      expect(await res.text()).toContain('Check your email')
      expect(tries).toBe(1)
      expect(await accounts()).toHaveLength(1)
      // Still being sent, and kept going past the answer.
      const last = waiting.at(-1)
      expect(await Promise.race([last, new Promise(r => setTimeout(() => r('going'), 20))])).toBe(
        'going'
      )
      done()
      await last
      expect(tries).toBe(1)
    } finally {
      restore()
    }
  })

  test('an account confirmed while its email seemed to fail is kept', async () => {
    mailing(async () => {
      await kith.sql.run('update accounts set email_verified_at = ?', clock)
      throw new Error('the answer was lost')
    })
    const res = await onSu('sign-up', WREN)
    expect(res.status).toBe(202)
    expect(await res.text()).toContain('Sign in')
    expect(await accounts()).toHaveLength(1)
    expect((await onSu('sign-in', WREN)).status).toBe(200)
  })

  /** Deletes of accounts fail this many times. */
  const failDeletes = (times: number) => {
    const { run, first } = kith.sql
    let left = times
    const guard = (query: string) => {
      if (query.startsWith('delete from accounts') && left-- > 0) throw new Error('D1 is away')
    }
    kith.sql.run = async (query, ...params) => {
      guard(query)
      return run(query, ...params)
    }
    kith.sql.first = async (query, ...params) => {
      guard(query)
      return first(query, ...params)
    }
  }

  test('an account that could not be taken away at first is tried once more', async () => {
    mailing(async () => Promise.reject(new Error('mail is down')))
    failDeletes(1)
    expect(await (await onSu('sign-up', WREN)).text()).toContain('isn’t made yet')
    expect(await accounts()).toHaveLength(0)
  })

  test('an account that stays is never called not made: a reset finishes it', async () => {
    const working = kith.password
    mailing(async () => Promise.reject(new Error('mail is down')))
    failDeletes(2)
    const res = await onSu('sign-up', WREN)
    const said = await res.text()
    expect(res.status).toBe(503)
    expect(said).not.toContain('isn’t made')
    expect(said).toContain('reset your password')
    kith.password = working
    await onSu('forgot', { email: WREN.email })
    const token = linkIn(sent.at(-1)).searchParams.get('token')
    expect((await onSu('reset', { token, password: 'a brand new password' })).status).toBe(200)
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

  test('changed on Kith but not signed in here, it says to sign in with the new one', async () => {
    await signedUp()
    await onSu('forgot', { email: WREN.email })
    const token = linkIn(sent.at(-1)).searchParams.get('token')
    ;(
      globalThis.fetch as unknown as { mockImplementationOnce(f: unknown): void }
    ).mockImplementationOnce(async () => new Response('busy', { status: 503 }))
    const res = await onSu('reset', { token, password: 'a brand new password' })
    expect(res.status).toBe(202)
    expect(await res.json()).toEqual({ message: 'Your password is changed. Sign in with it.' })
    expect(sessionOf(res)).toBe('')
    const now = await onSu('sign-in', { email: WREN.email, password: 'a brand new password' })
    expect(now.status).toBe(200)
  })
})

describe('Kith.town going quiet', () => {
  const quiet = (relay: { fetch(request: Request): Promise<Response> }) => {
    su = { ...su, handOff: { ...su.handOff!, relay } }
  }
  let restore: () => void
  beforeEach(() => {
    restore = shortLimits()
  })
  afterEach(() => restore())

  test('ends a sign-in with an answer, headers sent or not', async () => {
    quiet({ fetch: () => new Promise(() => undefined) })
    expect((await onSu('sign-in', WREN)).status).toBe(502)
    quiet({ fetch: async () => new Response(new ReadableStream()) })
    expect((await onSu('sign-in', WREN)).status).toBe(502)
  })

  test('ends a reset saying the new password may already work', async () => {
    quiet({ fetch: () => new Promise(() => undefined) })
    const res = await onSu('reset', { token: 't', password: 'a brand new password' })
    expect(res.status).toBe(502)
    const { errorMessage } = (await res.json()) as { errorMessage: string }
    expect(errorMessage).toContain('Try signing in with your new password')
    expect(errorMessage).toContain('ask for a new one')
  })

  test('ends a sign-up saying the account may be made', async () => {
    quiet({ fetch: () => new Promise(() => undefined) })
    const res = await onSu('sign-up', WREN)
    expect(res.status).toBe(502)
    expect(await res.text()).toContain('may be made')
  })
})

describe('a game site’s own Discord sign-in', () => {
  const DISCORD = '123456789012345678'
  const kithRow = (sql: string, ...bindings: string[]) =>
    (kith.sql as ReturnType<typeof testDatabase>).sqlite.run(sql, bindings)
  const accountsOnSu = () =>
    (su.sql as ReturnType<typeof testDatabase>).sqlite
      .query('select account_id, discord_id, central_id from accounts order by created_at')
      .all() as { account_id: string; discord_id: string | null; central_id: string | null }[]

  /** Signed in on SU by SU's own Discord round trip. */
  async function byDiscord(): Promise<Response> {
    su = { ...su, discord: { clientId: 'client', clientSecret: 'secret' } }
    spyOn(globalThis, 'fetch').mockImplementation((async (
      input: string | URL | Request,
      init?: RequestInit
    ) => {
      const request = new Request(input instanceof Request ? input.url : String(input), init)
      const { url } = request
      if (url.includes('/oauth2/token'))
        return Response.json({ access_token: 'at', token_type: 'Bearer', expires_in: 60 })
      if (url.includes('/users/@me'))
        return Response.json({ id: DISCORD, username: 'wren', global_name: 'Wren', avatar: null })
      return (await createAuth(kith).handle(request)) ?? new Response('none', { status: 404 })
    }) as unknown as typeof fetch)
    const auth = createAuth(su)
    const leave = await auth.handle(new Request(`${SU}${AUTH_PATHS.signIn}`))
    const state = new URL(leave?.headers.get('location') ?? '').searchParams.get('state')
    const cookie = (leave?.headers.getSetCookie() ?? []).map(c => c.split(';')[0]).join('; ')
    const back = await auth.handle(
      new Request(`${SU}${AUTH_PATHS.callback}?code=c&state=${state}`, { headers: { cookie } })
    )
    if (!back) throw new Error('no answer')
    return back
  }

  test('opens the account of the Kith account that Discord is attached to', async () => {
    const token = await signedUp()
    const mail = await onSu('sign-in', { ...WREN, confirm: token })
    const mine = (await whoOnSu(sessionOf(mail)))?.account
    kithRow('update accounts set linked_discord_id = ?', DISCORD)
    expect((await whoOnSu(sessionOf(await byDiscord())))?.account).toBe(mine ?? 'none')
    expect(accountsOnSu()).toHaveLength(1)
    // Taken off on Kith, it is somebody apart at once.
    kithRow('update accounts set linked_discord_id = null')
    const apart = await whoOnSu(sessionOf(await byDiscord()))
    expect(apart?.account).not.toBe(mine)
    expect(accountsOnSu().map(row => row.discord_id)).toEqual([null, DISCORD])
  })

  test('makes that account when it comes first, as Sign in with Kith would', async () => {
    await signedUp()
    kithRow('update accounts set linked_discord_id = ?, email_verified_at = 1', DISCORD)
    const first = (await whoOnSu(sessionOf(await byDiscord())))?.account
    expect(accountsOnSu()).toMatchObject([{ discord_id: null, account_id: first ?? '' }])
    const mail = await onSu('sign-in', WREN)
    expect((await whoOnSu(sessionOf(mail)))?.account).toBe(first ?? 'none')
  })

  test('is its own account for any other Discord, an unconfirmed address, or a Kith from before it was asked', async () => {
    await signedUp()
    kithRow('update accounts set linked_discord_id = ?', DISCORD)
    await byDiscord()
    expect(accountsOnSu()).toMatchObject([{ discord_id: DISCORD, central_id: null }])
    su = {
      ...su,
      sql: testDatabase({ sql: [SIGN_IN_SQL, HAND_OFF_SQL, HAND_OFF_TIE_SQL] }),
      handOff: {
        ...su.handOff!,
        relay: { fetch: () => Promise.resolve(new Response(null, { status: 404 })) }
      }
    }
    kithRow('update accounts set email_verified_at = 1')
    await byDiscord()
    expect(accountsOnSu()).toMatchObject([{ discord_id: DISCORD }])
  })

  test('makes no account while Kith cannot say, and opens the one here all the same', async () => {
    const relay = su.handOff!.relay
    const away = { fetch: () => Promise.reject(new Error('Kith is away')) }
    su = { ...su, handOff: { ...su.handOff!, relay: away } }
    expect(sessionOf(await byDiscord())).toBe('')
    expect(accountsOnSu()).toEqual([])
    su = { ...su, handOff: { ...su.handOff!, relay } }
    const mine = (await whoOnSu(sessionOf(await byDiscord())))?.account
    su = { ...su, handOff: { ...su.handOff!, relay: away } }
    expect((await whoOnSu(sessionOf(await byDiscord())))?.account).toBe(mine ?? 'none')
  })

  test('waits no longer on an answer that stalls after its headers', async () => {
    const stalled = new Response(new ReadableStream({ start: () => undefined }), { status: 200 })
    const relay = { fetch: () => Promise.resolve(stalled) }
    const timer = spyOn(globalThis, 'setTimeout').mockImplementation(((done: () => void) => {
      queueMicrotask(done)
      return 0
    }) as unknown as typeof setTimeout)
    try {
      await expect(accountIdOfAttached(su.sql, { relay, trusts: 'kith' }, DISCORD)).rejects.toThrow(
        'in time'
      )
    } finally {
      timer.mockRestore()
    }
  })

  test('opens that account when the Discord is attached as its own is being made', async () => {
    await signedUp()
    kithRow('update accounts set email_verified_at = 1')
    const relay = su.handOff!.relay!
    let asked = 0
    const attaching = {
      fetch: async (request: Request) => {
        // As the account is saved here, between the two times Kith is asked.
        if (++asked === 2) kithRow('update accounts set linked_discord_id = ?', DISCORD)
        return relay.fetch(request)
      }
    }
    su = { ...su, handOff: { ...su.handOff!, relay: attaching } }
    const mine = (await whoOnSu(sessionOf(await byDiscord())))?.account
    expect(accountsOnSu()).toMatchObject([{ account_id: mine ?? 'none', discord_id: null }])
    // Not answered the second time, the first answer stands and nothing is taken back.
    kithRow('update accounts set linked_discord_id = null')
    let again = 0
    const failing = {
      fetch: (request: Request) =>
        ++again === 2 ? Promise.reject(new Error('Kith is away')) : relay.fetch(request)
    }
    su = { ...su, handOff: { ...su.handOff!, relay: failing } }
    expect(sessionOf(await byDiscord())).not.toBe('')
    expect(accountsOnSu().map(row => row.discord_id)).toEqual([null, DISCORD])
  })

  test('never takes the new account from another tab already signed in to it', async () => {
    await signedUp()
    kithRow('update accounts set email_verified_at = 1')
    const relay = su.handOff!.relay!
    let asked = 0
    const joined = {
      fetch: async (request: Request) => {
        if (++asked === 2) {
          await openSession(su.sql, accountsOnSu()[0]?.account_id ?? '', clock)
          kithRow('update accounts set linked_discord_id = ?', DISCORD)
        }
        return relay.fetch(request)
      }
    }
    su = { ...su, handOff: { ...su.handOff!, relay: joined } }
    await byDiscord()
    expect(accountsOnSu().map(row => row.discord_id)).toEqual([DISCORD, null])
  })

  test('claims one made ahead only for somebody with no account here already', async () => {
    const ahead = () =>
      (su.sql as ReturnType<typeof testDatabase>).sqlite.run(
        `insert into accounts (account_id, discord_id, name, created_at, updated_at)
         values ('su-ahead', 'pending:wren', 'Wren', 1, 1)`
      )
    const token = await signedUp()
    su = { ...su, claimWaiting: true }
    const mail = await onSu('sign-in', { ...WREN, confirm: token })
    const mine = (await whoOnSu(sessionOf(mail)))?.account
    kithRow('update accounts set linked_discord_id = ?', DISCORD)
    ahead()
    expect((await whoOnSu(sessionOf(await byDiscord())))?.account).toBe(mine ?? 'none')
    expect(accountsOnSu().map(row => row.discord_id)).toContain('pending:wren')
    // With nothing of theirs here, it is theirs.
    su = { ...su, sql: testDatabase({ sql: [SIGN_IN_SQL, HAND_OFF_SQL, HAND_OFF_TIE_SQL] }) }
    ahead()
    expect((await whoOnSu(sessionOf(await byDiscord())))?.account).toBe('su-ahead')
  })

  test('finds the account here for a bot that knows only the Discord', async () => {
    const find = () => accountIdOfAttached(su.sql, su.handOff, DISCORD)
    const token = await signedUp()
    expect(await find()).toBeNull()
    kithRow('update accounts set linked_discord_id = ?', DISCORD)
    const mail = await onSu('sign-in', { ...WREN, confirm: token })
    expect(await find()).toBe((await whoOnSu(sessionOf(mail)))?.account ?? 'none')
    expect(accountsOnSu()).toHaveLength(1)
  })

  test('is asked by a site it lists, never through a browser', async () => {
    const ask = (site: string, discordId: unknown) =>
      createAuth(kith).relay(
        new Request('https://kith.internal/auth/relay/attached/', {
          method: 'POST',
          body: JSON.stringify({ discordId })
        }),
        { site }
      )
    expect((await ask('elsewhere', DISCORD)).status).toBe(404)
    expect((await ask('su', 'x')).status).toBe(400)
    expect(await (await ask('su', DISCORD)).json()).toEqual({ account: null })
    const typed = await createAuth(su).handle(
      new Request(`${SU}/auth/relay/attached/`, {
        method: 'POST',
        headers: { origin: SU },
        body: JSON.stringify({ discordId: DISCORD })
      })
    )
    expect(typed?.status ?? 404).toBe(404)
    expect(relayed).toHaveLength(0)
  })
})

describe('the central site’s relay', () => {
  test('answers only a site it lists', async () => {
    su = { ...su, handOff: { ...su.handOff!, relay: binding('elsewhere') } }
    expect((await onSu('sign-up', WREN)).status).toBe(404)
    expect(sent).toHaveLength(0)
  })

  for (const route of ['sign-up', 'sign-in', 'reset'] as const)
    test(`finishes a ${route} even when the site stops waiting`, async () => {
      await signedUp()
      await onSu('forgot', { email: WREN.email })
      const token = linkIn(sent.at(-1)).searchParams.get('token')
      const kept: Promise<unknown>[] = []
      const answer = createAuth(kith).relay(
        new Request(`https://kith.internal/auth/relay/${route}/`, {
          method: 'POST',
          body: JSON.stringify({
            ...WREN,
            email: 'new@example.com',
            token,
            challenge: 'a'.repeat(64)
          })
        }),
        { site: 'su', ctx: { waitUntil: p => void kept.push(p) } }
      )
      const res = await answer
      expect(kept).toHaveLength(1)
      expect(await kept[0]).toBe(res)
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
    expect(back?.headers.getSetCookie().some(c => c.startsWith('su_failed='))).toBe(false)
  })

  for (const [what, broken] of [
    ['Kith fails to answer for them', 'kith'],
    ['the sign-in cannot be saved here', 'su']
  ] as const)
    test(`signed in on Kith, but ${what}: lands on the sign-in page, marked failed`, async () => {
      const token = await signedUp()
      await onSu('sign-in', { email: WREN.email, password: WREN.password, confirm: token })
      const account = await kith.sql.first<{ account_id: string }>(
        'select account_id from accounts'
      )
      const kithSession = `kith_session=${await openSession(kith.sql, account?.account_id ?? '', clock)}`
      const out = await leave('1')
      const handOff = (out?.headers.getSetCookie() ?? [])[0]?.split(';')[0] ?? ''
      const give = await createAuth(kith).handle(
        new Request(out?.headers.get('location') ?? '', { headers: { cookie: kithSession } })
      )
      if (broken === 'kith')
        (
          globalThis.fetch as unknown as { mockImplementationOnce(f: unknown): void }
        ).mockImplementationOnce(async () => new Response('busy', { status: 503 }))
      else {
        const run = su.sql.run.bind(su.sql)
        su.sql.run = async (query, ...params) => {
          if (query.includes('insert into sessions')) throw new Error('D1 is away')
          return run(query, ...params)
        }
      }
      const back = await createAuth(su).handle(
        new Request(give?.headers.get('location') ?? '', { headers: { cookie: handOff } })
      )
      expect(new URL(back?.headers.get('location') ?? '', SU).pathname).toBe('/sign-in/')
      expect(back?.headers.getSetCookie().some(c => c.startsWith('su_failed=1'))).toBe(true)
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
