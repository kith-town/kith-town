import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/http/app.ts'
import worker from '../public/game-sw.js?raw'

const app = createApp()
const get = (path: string, init?: RequestInit) =>
  app.fetch(new Request(`https://kith.test${path}`, { redirect: 'manual', ...init }), env)

/** Campaigns were at `/games`: every link shared before then is sent on (src/http/moved.ts). */
describe('an address from before campaigns moved', () => {
  it.each([
    ['/games', '/campaigns'],
    ['/games/', '/campaigns/'],
    ['/games?show=run&circle=den', '/campaigns?show=run&circle=den'],
    ['/games/umbra', '/campaigns/umbra'],
    [
      '/games/umbra?signup=in&for=campaign%3Aumbra',
      '/campaigns/umbra?signup=in&for=campaign%3Aumbra'
    ],
    ['/games/umbra/sessions/s%201', '/campaigns/umbra/sessions/s%201'],
    ['/games/umbra/wiki/the-keep?history=true', '/campaigns/umbra/wiki/the-keep?history=true'],
    ['/games/umbra/settings/reminders', '/campaigns/umbra/settings/reminders'],
    ['/games/umbra/manifest.webmanifest', '/campaigns/umbra/manifest.webmanifest'],
    ['/Games/umbra', '/campaigns/umbra'],
    ['/games//elsewhere.example', '/campaigns//elsewhere.example']
  ])('sends %s to %s', async (from, to) => {
    for (const method of ['GET', 'HEAD']) {
      const res = await get(from, { method })
      expect(res.status).toBe(301)
      expect(res.headers.get('location')).toBe(to)
    }
  })

  it('leaves every other address alone', async () => {
    for (const path of ['/gamesome', '/api/v1/games', '/campaigns', '/campaigns/games'])
      expect((await get(path)).status).not.toBe(301)
  })
})

describe('the worker a browser kept for an old address', () => {
  /** The script as a browser runs it for one scope, and what it answers a page load with. */
  function at(scope: string) {
    const on: Record<string, (event: unknown) => void> = {}
    const self = {
      registration: { scope: `https://kith.test${scope}` },
      location: new URL('https://kith.test/game-sw.js'),
      addEventListener: (type: string, act: (event: unknown) => void) => (on[type] = act)
    }
    new Function('self', worker)(self)
    return (path: string, mode = 'navigate') => {
      let answer: Response | undefined
      on.fetch!({
        request: { method: 'GET', mode, url: `https://kith.test${path}` },
        respondWith: (given: Response) => (answer = given)
      })
      return answer
    }
  }

  it('sends its page loads on, without asking the network', () => {
    const load = at('/games/umbra')
    expect(load('/games/umbra')?.headers.get('location')).toBe('https://kith.test/campaigns/umbra')
    expect(load('/games/umbra/sessions?a=1')?.headers.get('location')).toBe(
      'https://kith.test/campaigns/umbra/sessions?a=1'
    )
  })

  it('touches nothing else', () => {
    const load = at('/games/umbra')
    expect(load('/games/umbra-two')).toBeUndefined()
    expect(load('/api/v1/session', 'cors')).toBeUndefined()
  })
})
