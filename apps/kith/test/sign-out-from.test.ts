import { describe, expect, it } from 'vitest'
import { SESSION_COOKIE } from '../src/console/cookies.ts'
import { createApp } from '../src/http/app.ts'
import { env } from 'cloudflare:test'

const app = createApp()
const from = (query: string, init: RequestInit = {}) =>
  app.fetch(
    new Request(`https://kith.test/auth/sign-out-from/?${query}`, { redirect: 'manual', ...init }),
    env
  )

describe('a game site’s old page, sent here on signing out', () => {
  it('goes back to the page on that site, and signs nobody out here', async () => {
    const res = await from('for=salvageunion&to=%2Fbuild%2F%3Fa%3D1')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://salvageunion.io/build/?a=1')
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  it('signs out from the page that asked, on its button alone', async () => {
    const press = (origin: string) =>
      from('for=salvageunion&to=%2F', { method: 'POST', headers: { origin } })
    expect((await press('https://evil.example')).status).toBe(403)
    const res = await press('https://kith.test')
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('https://salvageunion.io/')
    expect(res.headers.get('set-cookie')).toContain(`${SESSION_COOKIE}=;`)
    expect(res.headers.get('clear-site-data')).toBe('"storage"')
  })

  it('never leaves for a site Kith does not list, nor another origin', async () => {
    expect((await from('for=__proto__&to=%2F')).headers.get('location')).toBe('/')
    for (const to of ['//evil.example/', '/\\evil.example', 'https://evil.example/']) {
      const res = await from(`for=duality-town&to=${encodeURIComponent(to)}`)
      expect(new URL(res.headers.get('location') ?? '').origin).toBe('https://duality.town')
    }
  })
})
