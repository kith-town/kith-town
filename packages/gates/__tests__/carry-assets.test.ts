import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CARRIED_PATH, carryAssets } from '../src/carry-assets'
import { main } from '../src/cli'

const HOUR = 60 * 60 * 1000
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A build holding these hashed files. */
function build(...names: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'carry-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'assets'))
  for (const name of names) writeFileSync(join(dir, 'assets', name), `new ${name}`)
  return dir
}

const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html' } })

/** A live site serving a build's folder; a missing file gets the app's HTML, as Kith.town's did. */
const serving = (dir: string) => async (url: string) => {
  const file = join(dir, new URL(url).pathname)
  return new URL(url).pathname !== '/' && existsSync(file)
    ? new Response(readFileSync(file), { headers: { 'content-type': 'text/css' } })
    : html('<link rel="stylesheet" href="/assets/one.css">')
}

const base = { site: 'https://lantern.town', prefix: '/assets/', pause: 0, log: () => undefined }
const listOf = (dir: string) => JSON.parse(readFileSync(join(dir, CARRIED_PATH), 'utf8'))
const has = (dir: string, name: string) => existsSync(join(dir, 'assets', name))

describe('carryAssets', () => {
  test('a release keeps the one before it, and drops it a day after it was replaced', async () => {
    const first = build('one.css', 'same.js')
    await carryAssets({ ...base, dir: first, fetch: serving(first), now: () => 0 })
    // A week later: how long the first release was live doesn't count against its files.
    const week = 7 * 24 * HOUR
    const second = build('two.css', 'same.js')
    const result = await carryAssets({
      ...base,
      dir: second,
      fetch: serving(first),
      now: () => week
    })
    expect(result).toEqual({ carried: ['/assets/one.css'], missing: [] })
    expect(readFileSync(join(second, 'assets/one.css'), 'utf8')).toBe('new one.css')
    expect(listOf(second)).toEqual({
      current: ['/assets/same.js', '/assets/two.css'],
      older: { '/assets/one.css': week }
    })
    const third = build('three.css')
    await carryAssets({ ...base, dir: third, fetch: serving(second), now: () => week + HOUR })
    expect(['one.css', 'two.css', 'same.js'].map(name => has(third, name))).toEqual([
      true,
      true,
      true
    ])
    const fourth = build('four.css')
    await carryAssets({ ...base, dir: fourth, fetch: serving(third), now: () => week + 24 * HOUR })
    expect(['one.css', 'two.css', 'three.css'].map(name => has(fourth, name))).toEqual([
      false,
      true,
      true
    ])
  })

  test('a live release with no list gives the files its home page names', async () => {
    const live = build('one.css', 'chunk.js')
    const next = build('two.css')
    await carryAssets({ ...base, dir: next, fetch: serving(live) })
    expect(has(next, 'one.css')).toBe(true)
    expect(has(next, 'chunk.js')).toBe(false)
  })

  test('a site that is down, or a file it no longer has, never stops the deploy', async () => {
    const next = build('two.css')
    let asked = 0
    const down = async () => {
      asked++
      return new Response('', { status: 503 })
    }
    expect(await carryAssets({ ...base, dir: next, fetch: down })).toEqual({
      carried: [],
      missing: []
    })
    expect(asked).toBe(3)
    expect(listOf(next).current).toEqual(['/assets/two.css'])
    const live = build('one.css')
    writeFileSync(
      join(live, CARRIED_PATH),
      JSON.stringify({ current: ['/assets/one.css', '/assets/gone.css'], older: {} })
    )
    const result = await carryAssets({ ...base, dir: next, fetch: serving(live) })
    expect(result).toEqual({ carried: ['/assets/one.css'], missing: ['/assets/gone.css'] })
    // The app's HTML never lands as a stylesheet.
    expect(has(next, 'gone.css')).toBe(false)
  })

  test('a site that stops answering holds a deploy up no longer than its budget', async () => {
    const live = build('one.css')
    const current = Array.from({ length: 50 }, (_, i) => `/assets/${i}.css`)
    writeFileSync(join(live, CARRIED_PATH), JSON.stringify({ current, older: {} }))
    let asked = 0
    const hangs = (url: string, init?: RequestInit): Promise<Response> => {
      if (url.endsWith(CARRIED_PATH)) return serving(live)(url)
      asked++
      return new Promise((_, reject) =>
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      )
    }
    const next = build('two.css')
    const result = await carryAssets({ ...base, dir: next, fetch: hangs, budget: 50 })
    expect(result.missing).toHaveLength(50)
    // The first of each lane, never tried again.
    expect(asked).toBe(16)
    expect(listOf(next).older).toEqual({})
  })

  test('a list naming a path outside the hashed folder writes nothing there', async () => {
    const live = build()
    writeFileSync(
      join(live, CARRIED_PATH),
      JSON.stringify({ current: ['/assets/../index.html', '/worker.js', 7], older: { '/x': 1 } })
    )
    const next = build('two.css')
    const fetch = async (url: string) =>
      url.endsWith(CARRIED_PATH) ? serving(live)(url) : new Response('bad')
    expect((await carryAssets({ ...base, dir: next, fetch })).carried).toEqual([])
    expect(existsSync(join(next, 'index.html'))).toBe(false)
  })

  test('the command wants a folder, a site and a prefix, and a build that has the prefix', async () => {
    const errors: string[] = []
    const error = (line: string) => errors.push(line)
    expect(await main(['carry-assets', 'dist'], { error })).toBe(2)
    const args = ['carry-assets', build(), '--site=https://lantern.town', '--prefix=/_astro/']
    expect(await main(args, { error })).toBe(1)
    expect(errors.at(-1)).toContain('the build has no')
  })
})
