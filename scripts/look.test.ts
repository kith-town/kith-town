import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { parseArgs, runs } from './look'

const SHA = 'a'.repeat(40)
let commit: string | null = SHA
const server = Bun.serve({
  port: 0,
  fetch: () => (commit ? Response.json({ commit }) : new Response('<html>', { status: 200 }))
})
const origin = `http://localhost:${server.port}`
const proxy = process.env.NO_PROXY
beforeAll(() => {
  process.env.NO_PROXY = 'localhost'
})
afterAll(() => {
  process.env.NO_PROXY = proxy ?? ''
  server.stop(true)
})

describe('looking at a site', () => {
  test('opens the usual pages and the ones it is given, each once', () => {
    const {
      origin: at,
      pages,
      commit: want
    } = parseArgs(['duality', 'staging', '--commit', SHA, '/weapons/', '/'])
    expect(at).toBe('https://staging.duality.town')
    expect(pages.filter(page => page === '/')).toEqual(['/'])
    expect(pages.at(-1)).toBe('/weapons/')
    expect(want).toBe(SHA)
  })

  test('refuses a site, an address or a page it does not know', () => {
    for (const argv of [
      ['vellum', 'staging'],
      ['su', 'live'],
      ['su', 'staging', 'chassis'],
      ['su', 'staging', '//elsewhere.example'],
      ['su', 'staging', '--commit', 'main']
    ])
      expect(() => parseArgs(argv)).toThrow('usage')
  })

  test('holds the site to the commit it should run', async () => {
    const once = { tries: 1 }
    expect(await runs(origin, SHA.slice(0, 7), once)).toBeUndefined()
    expect(await runs(origin, 'b'.repeat(40), once)).toContain(`runs ${SHA}`)
    commit = null
    expect(await runs(origin, SHA, once)).toContain("doesn't say")
  })
})
