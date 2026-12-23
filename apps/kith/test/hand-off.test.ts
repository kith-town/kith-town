import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/http/app.ts'
import { NEXT_COOKIE, SESSION_COOKIE, STATE_COOKIE } from '../src/console/cookies.ts'
import { HAND_OFF_PATH, SIGN_IN_PAGE } from '../src/console/hand-off.ts'
import { signedIn } from './sign-in.ts'

/**
 * Sign in with Kith: Kith gives a game site a pass for whoever is signed in,
 * and answers that site's Worker who it was. The flow itself is the kit's
 * (`@kithtown/worker/auth`, tested there); this is Kith's wiring of it.
 */
const app = createApp()
const STATE = 'S'.repeat(22)
const VERIFIER = 'v'.repeat(43)

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}

const get = (path: string, cookie?: string) =>
  app.fetch(
    new Request(`https://kith.test${path}`, {
      redirect: 'manual',
      ...(cookie ? { headers: { cookie } } : {})
    }),
    env
  )

const post = (path: string, body: unknown) =>
  app.fetch(
    new Request(`https://kith.test${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://kith.test' },
      body: JSON.stringify(body)
    }),
    env,
    {
      waitUntil: () => undefined,
      passThroughOnException: () => undefined
    } as unknown as ExecutionContext
  )

const redeem = (body: unknown) =>
  app.fetch(
    new Request(`https://kith.test${HAND_OFF_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }),
    env
  )

async function ask(cookie?: string, extra = '') {
  const challenge = await sha256Hex(VERIFIER)
  return get(
    `${HAND_OFF_PATH}?for=salvageunion&state=${STATE}&challenge=${challenge}${extra}`,
    cookie
  )
}

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM sign_in_passes').run()
  await env.DB.prepare('DELETE FROM sign_in_sessions').run()
  await env.DB.prepare('DELETE FROM sign_in_tokens').run()
  await env.DB.prepare('DELETE FROM sign_in_attempts').run()
  await env.DB.prepare('DELETE FROM sign_in_accounts').run()
  await env.DB.prepare('DELETE FROM users').run()
  await env.DB.prepare(
    "INSERT INTO users (discord_id, discord_user_id, username, global_name, feed_token) VALUES ('1001', '1001', 'ada', 'Ada', 'ft-1001')"
  ).run()
})

describe('Sign in with Kith', () => {
  it('gives a signed-in visitor a pass for SalvageUnion.io, and answers its Worker once', async () => {
    const session = `${SESSION_COOKIE}=${await signedIn(env, '1001')}`
    const res = await ask(session)
    expect(res.status).toBe(302)
    const back = new URL(res.headers.get('location') ?? '')
    expect(back.origin + back.pathname).toBe('https://salvageunion.io/auth/hand-off/')
    expect(back.searchParams.get('from')).toBe('kith')
    expect(back.searchParams.get('state')).toBe(STATE)
    const code = back.searchParams.get('code') ?? ''
    expect(code).toMatch(/^[0-9a-f]{64}$/)

    const first = await redeem({ code, verifier: VERIFIER, for: 'salvageunion' })
    expect(first.status).toBe(200)
    const who = (await first.json()) as { account: string; discordId: string; name: string }
    expect(who.discordId).toBe('1001')
    expect(who.name).toBe('Ada')
    expect((await redeem({ code, verifier: VERIFIER, for: 'salvageunion' })).status).toBe(401)
  })

  it('sends a signed-out visitor from a "Sign in with Kith" button to sign in, then back', async () => {
    const res = await ask(undefined, '&sign-in=1')
    const page = new URL(res.headers.get('location') ?? '', 'https://kith.test')
    expect(page.pathname).toBe(SIGN_IN_PAGE)
    expect(page.searchParams.get('site')).toBe('salvageunion')
    const resume = page.searchParams.get('to') ?? ''
    expect(resume.startsWith(`${HAND_OFF_PATH}?for=salvageunion`)).toBe(true)
    // The shared sign-in page (the SPA's), which names the game.
    const login = await get(`${page.pathname}${page.search}`)
    expect(login.status).toBe(200)
    expect(login.headers.get('content-type')).toContain('text/html')
    // Its Continue with Discord: Kith's own sign-in, coming back to the hand-off.
    const discord = await get(`/console/login?${new URLSearchParams({ to: resume })}`)
    expect(discord.status).toBe(302)
    expect(discord.headers.get('set-cookie')).toContain(
      `${NEXT_COOKIE}=${encodeURIComponent(resume)}`
    )
  })

  it('gives an account made by email a pass once its address is confirmed', async () => {
    const made = await post('/auth/sign-up/', {
      name: 'Bea',
      email: 'bea@example.com',
      password: 'a long enough password'
    })
    expect(made.status).toBe(200)
    const cookie = (made.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    expect(cookie.startsWith(`${SESSION_COOKIE}=`)).toBe(true)
    // Not yet confirmed: the site gets nobody, and from its button the
    // visitor waits on the account's page for the confirmation.
    const early = await ask(cookie)
    expect(new URL(early.headers.get('location') ?? '').searchParams.get('none')).toBe('1')
    const button = new URL(
      (await ask(cookie, '&sign-in=1')).headers.get('location') ?? '',
      'https://kith.test'
    )
    expect(button.pathname).toBe('/signed-in/')
    expect(button.searchParams.get('to')?.startsWith(`${HAND_OFF_PATH}?for=salvageunion`)).toBe(
      true
    )

    await env.DB.prepare('UPDATE sign_in_accounts SET email_verified_at = 1').run()
    const res = await ask(cookie)
    const code = new URL(res.headers.get('location') ?? '').searchParams.get('code') ?? ''
    expect(code).toMatch(/^[0-9a-f]{64}$/)
    const who = (await (
      await redeem({ code, verifier: VERIFIER, for: 'salvageunion' })
    ).json()) as { account: string; discordId: string | null; name: string }
    expect(who.discordId ?? null).toBeNull()
    expect(who.name).toBe('Bea')
    expect(who.account).toMatch(/\S/)
  })

  it('lets an account made by email sign out and delete itself, but never one born by Discord', async () => {
    const made = await post('/auth/sign-up/', {
      name: 'Bea',
      email: 'bea@example.com',
      password: 'a long enough password'
    })
    expect((await made.json()) as { to: string }).toEqual({ to: '/signed-in/' })
    const cookie = (made.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    const send = (path: string, who: string) =>
      app.fetch(
        new Request(`https://kith.test${path}`, {
          method: 'POST',
          headers: { cookie: who, origin: 'https://kith.test' }
        }),
        env
      )
    const discord = `${SESSION_COOKIE}=${await signedIn(env, '1001')}`
    expect((await send('/auth/delete-account/', discord)).status).toBe(409)
    expect(
      await env.DB.prepare("SELECT count(*) AS n FROM users WHERE discord_id = '1001'").first<{
        n: number
      }>()
    ).toEqual({ n: 1 })

    const file = await app.fetch(
      new Request('https://kith.test/auth/export-account/', { headers: { cookie } }),
      env
    )
    expect(file.status).toBe(200)
    expect(await file.text()).toContain('bea@example.com')
    expect((await send('/auth/delete-account/', cookie)).ok).toBe(true)
    const left = await env.DB.prepare(
      'SELECT count(*) AS n FROM sign_in_accounts WHERE password_email IS NOT NULL'
    ).first<{ n: number }>()
    expect(left?.n).toBe(0)
  })

  it('offers Google on the sign-in page only once its client is set', async () => {
    expect(await (await get('/auth/methods/')).json()).toEqual({ methods: 'email discord' })
    const withGoogle = await app.fetch(new Request('https://kith.test/auth/methods/'), {
      ...env,
      GOOGLE_SIGN_IN_CLIENT_ID: 'id',
      GOOGLE_SIGN_IN_CLIENT_SECRET: 'secret'
    })
    expect(await withGoogle.json()).toEqual({ methods: 'email google discord' })
  })

  it('keeps an account made by email signed in while it is used, as Kith does its own', async () => {
    const made = await post('/auth/sign-up/', {
      name: 'Bea',
      email: 'bea@example.com',
      password: 'a long enough password'
    })
    const cookie = (made.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    // Half-way through its life, a visit renews it.
    await env.DB.prepare('UPDATE sign_in_sessions SET expires_at = ?')
      .bind(Date.now() + 1000)
      .run()
    const visit = await get('/auth/methods/', cookie)
    expect(visit.headers.get('set-cookie') ?? '').toContain(`${SESSION_COOKIE}=`)
    const row = await env.DB.prepare('SELECT expires_at FROM sign_in_sessions').first<{
      expires_at: number
    }>()
    expect(row?.expires_at ?? 0).toBeGreaterThan(Date.now() + 86_400_000)
  })

  it('sends a visitor who cancelled Discord back to the site signed out, not round again', async () => {
    const res = await ask(undefined, '&sign-in=1&signin=cancelled')
    const back = new URL(res.headers.get('location') ?? '')
    expect(back.origin).toBe('https://salvageunion.io')
    expect(back.searchParams.get('none')).toBe('1')
  })

  it('asks Discord which account when a site’s Continue with Discord finds one signed in', async () => {
    const session = `${SESSION_COOKIE}=${await signedIn(env, '1001')}`
    const discord = (await ask(session, '&sign-in=discord')).headers.get('location') ?? ''
    expect(discord).toContain('/console/login')
    const at = await get(discord, session)
    expect(new URL(at.headers.get('location') ?? '').searchParams.get('prompt')).toBe('consent')
    // Turned back at Discord, nobody is signed in there.
    const to = new URL(discord, 'https://kith.test').searchParams.get('to') ?? ''
    const back = await get(`${to}&signin=cancelled`, session)
    expect(new URL(back.headers.get('location') ?? '').searchParams.get('none')).toBe('1')
    const again = `${SESSION_COOKIE}=${await signedIn(env, '1001')}`
    // Nor where another tab has signed in on Kith.town meanwhile.
    const meanwhile = await get(`${to}&signin=cancelled`, again)
    expect(new URL(meanwhile.headers.get('location') ?? '').searchParams.get('none')).toBe('1')
    // Gone through with, even as the same person, they are.
    const went = await get(to, again)
    expect(new URL(went.headers.get('location') ?? '').searchParams.get('code')).not.toBeNull()
  })

  it('sends a signed-out visitor from a plain link back signed out', async () => {
    const res = await ask()
    expect(new URL(res.headers.get('location') ?? '').searchParams.get('none')).toBe('1')
  })

  it('sends a visitor whose Discord sign-in failed back to the site, not to an error page', async () => {
    const resume = `${HAND_OFF_PATH}?for=salvageunion&state=${STATE}&challenge=${await sha256Hex(VERIFIER)}&sign-in=1`
    const cookie = `${STATE_COOKIE}=expected; ${NEXT_COOKIE}=${encodeURIComponent(resume)}`
    const failed = await get('/console/callback?code=c&state=forged', cookie)
    const again = new URL(failed.headers.get('location') ?? '', 'https://kith.test')
    expect(again.pathname).toBe(HAND_OFF_PATH)
    expect(again.searchParams.get('signin')).toBe('failed')
    const back = await get(`${again.pathname}${again.search}`)
    expect(new URL(back.headers.get('location') ?? '').searchParams.get('none')).toBe('1')
  })

  it('gives no pass for somebody Kith no longer holds', async () => {
    const session = `${SESSION_COOKIE}=${await signedIn(env, '1001')}`
    await env.DB.prepare('DELETE FROM users').run()
    const res = await ask(session)
    expect(new URL(res.headers.get('location') ?? '').searchParams.get('none')).toBe('1')
  })

  it('gives nothing to a site it does not know', async () => {
    const session = `${SESSION_COOKIE}=${await signedIn(env, '1001')}`
    const res = await get(
      `${HAND_OFF_PATH}?for=evil&state=${STATE}&challenge=${'a'.repeat(64)}`,
      session
    )
    expect(res.status).toBe(400)
  })
})

describe('the username a pass carries', () => {
  const username = async () => {
    const session = `${SESSION_COOKIE}=${await signedIn(env, '1001')}`
    const code =
      new URL((await ask(session)).headers.get('location') ?? '').searchParams.get('code') ?? ''
    const res = await redeem({ code, verifier: VERIFIER, for: 'salvageunion' })
    return ((await res.json()) as { username?: string }).username
  }

  it('is one Discord gave a moment ago, never an older one', async () => {
    expect(await username()).toBe('ada')
    await env.DB.prepare('UPDATE users SET updated_at = unixepoch() - 300').run()
    expect(await username()).toBeUndefined()
  })
})
