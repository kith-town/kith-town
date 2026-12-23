import { env } from 'cloudflare:test'
import { kithSignOutHref } from '@kithtown/core/kith'
import { beforeEach, describe, expect, it } from 'vitest'
import { SESSION_COOKIE } from '../src/console/cookies.ts'
import { createApp } from '../src/http/app.ts'
import { signedIn } from './sign-in.ts'

/** Signing out of a game site ends the Kith.town session its sign-in opened. */
const app = createApp()

const from = (path: string, headers: Record<string, string>, method = 'GET') =>
  app.fetch(new Request(`https://kith.test${path}`, { method, redirect: 'manual', headers }), env)

/** The kit's own link, as a site sends the browser to it. */
const link = (site: string, to: string) => {
  const at = new URL(kithSignOutHref(site, to))
  return at.pathname + at.search
}

const sessions = async () =>
  (await env.DB.prepare('SELECT count(*) n FROM sign_in_sessions').first<{ n: number }>())?.n

let cookie: string

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM sign_in_sessions').run()
  await env.DB.prepare('DELETE FROM sign_in_accounts').run()
  await env.DB.prepare('DELETE FROM users').run()
  await env.DB.prepare(
    "INSERT INTO users (discord_id, discord_user_id, username, global_name, feed_token) VALUES ('1001', '1001', 'ada', 'Ada', 'ft-1001')"
  ).run()
  cookie = `${SESSION_COOKIE}=${await signedIn(env, '1001')}`
})

describe('signing out of a game site', () => {
  it('ends the session here and goes back to the page on that site', async () => {
    const at = link('salvageunion', '/build/?a=1')
    // The page presses its own button once it has seen that no writing is kept here.
    const page = await from(at, { cookie, referer: 'https://salvageunion.io/' })
    expect(await page.text()).toContain('("kith.draft:", "1001", true)')
    const res = await from(at, { cookie, origin: 'https://kith.test' }, 'POST')
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('https://salvageunion.io/build/?a=1')
    expect(res.headers.get('set-cookie')).toContain(`${SESSION_COOKIE}=;`)
    expect(await sessions()).toBe(0)
  })

  it('from anywhere else asks first, and changes nothing until pressed', async () => {
    for (const headers of [
      { cookie },
      { cookie, referer: 'https://evil.example/' },
      { cookie, referer: 'https://duality.town/' }
    ]) {
      const res = await from(link('salvageunion', '/'), headers)
      expect(res.status).toBe(200)
      const page = await res.text()
      expect(page).toContain('Sign out of Kith.town too?')
      expect(page).toContain('("kith.draft:", "1001", false)')
      expect(await sessions()).toBe(1)
    }
    const elsewhere = await from(
      link('salvageunion', '/'),
      { cookie, origin: 'https://evil.example' },
      'POST'
    )
    expect(elsewhere.status).toBe(403)
    expect(await sessions()).toBe(1)
    const pressed = await from(
      link('salvageunion', '/x'),
      { cookie, origin: 'https://kith.test' },
      'POST'
    )
    expect(pressed.status).toBe(303)
    expect(pressed.headers.get('location')).toBe('https://salvageunion.io/x')
    expect(await sessions()).toBe(0)
  })

  it('never leaves for a site Kith does not list, nor another origin', async () => {
    const unknown = await from(link('__proto__', '/'), { cookie })
    expect(unknown.headers.get('location')).toBe('/')
    expect(await sessions()).toBe(1)
    for (const to of ['//evil.example/', '/\\evil.example', 'https://evil.example/']) {
      const res = await from(link('duality-town', to), { origin: 'https://kith.test' }, 'POST')
      expect(new URL(res.headers.get('location') ?? '').origin).toBe('https://duality.town')
    }
  })
})
