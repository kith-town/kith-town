import { describe, expect, test } from 'bun:test'
import { optedOut } from '../src/usage/browser'
import {
  countUsage,
  handleUsage,
  MAX_ROUTE,
  routeOf,
  USAGE_PATH,
  type UsageDataset,
  usageEventName
} from '../src/usage/index'

type Point = Parameters<UsageDataset['writeDataPoint']>[0]

function dataset(): UsageDataset & { points: Point[] } {
  const points: Point[] = []
  return { points, writeDataPoint: p => void points.push(p) }
}

const SITE = 'https://example.town'

function post(body: string, headers: Record<string, string> = { origin: SITE }): Request {
  return new Request(`${SITE}${USAGE_PATH}`, {
    method: 'POST',
    body,
    headers: { 'content-length': String(new TextEncoder().encode(body).length), ...headers }
  })
}

describe('routeOf', () => {
  test.each([
    ['/build/', '/build/'],
    ['/campaigns/123/', '/campaigns/:id/'],
    ['/s/0f8fad5b-d9cb-469f-a165-70867728950e', '/s/:id'],
    ['/join/AbCdEfGhIjKlMnOpQr/', '/join/:id/'],
    ['/classes/bard/?x=secret#y', '/classes/bard/'],
    ['/bad/%E0%A4%A', '/bad/:id'],
    ['/adversaries/jagged-knife-bandit/', '/adversaries/jagged-knife-bandit/'],
    ['/rules/level-10-abilities-list/', '/rules/level-10-abilities-list/'],
    ['/t/k3j4h5g6f7d8s9a0q1w2/', '/t/:id/'],
    ['/u/john.smith@example.com/', '/u/:id/'],
    ['/characters/Aragorn/', '/characters/:id/'],
    ['/s/My%20Character%20Name/', '/s/:id/'],
    ['/changelog.xml', '/changelog.xml'],
    ['/join/q8x2k9m4z/', '/join/:id/'],
    ['/t/abcdefghijklmnopq/', '/t/:id/'],
    ['https://elsewhere.example/', '/'],
    ['//elsewhere.example/', '/'],
    ['', '/']
  ])('%s is %s', (path, route) => {
    expect(routeOf(path)).toBe(route)
  })

  test('a long route is cut', () => {
    expect(routeOf(`/${'a-b/'.repeat(100)}`)).toHaveLength(MAX_ROUTE)
  })
})

test('usageEventName keeps short lowercase names only', () => {
  expect(usageEventName('view')).toBe('view')
  expect(usageEventName('bot:roll')).toBe('bot:roll')
  expect(usageEventName('Sheet Saved')).toBeNull()
  expect(usageEventName('x'.repeat(41))).toBeNull()
})

describe('countUsage', () => {
  test('writes the site, event and route, and one', () => {
    const ds = dataset()
    countUsage(ds, 'example.town', { event: 'view', route: '/campaigns/42/' })
    expect(ds.points).toEqual([
      { indexes: ['example.town'], blobs: ['view', '/campaigns/:id/'], doubles: [1] }
    ])
  })

  test('no binding, a bad name, or a throwing binding: nothing, and no error', () => {
    countUsage(undefined, 'x', { event: 'view', route: '/' })
    const ds = dataset()
    countUsage(ds, 'x', { event: 'Bad Name', route: '/' })
    expect(ds.points).toEqual([])
    countUsage(
      {
        writeDataPoint: () => {
          throw new Error('down')
        }
      },
      'x',
      { event: 'view', route: '/' }
    )
  })
})

describe('handleUsage', () => {
  test('a view from the page is counted, answered 204', async () => {
    const ds = dataset()
    const res = await handleUsage(post('{"path":"/campaigns/9/?invite=abc"}'), ds, {
      site: 'example.town'
    })
    expect(res.status).toBe(204)
    expect(ds.points[0]?.blobs).toEqual(['view', '/campaigns/:id/'])
  })

  test('a named event and a site route', async () => {
    const ds = dataset()
    await handleUsage(post('{"path":"/c/Ana/","event":"sheet-saved"}'), ds, {
      site: 'example.town',
      route: p => (p.startsWith('/c/') ? '/c/:name/' : p)
    })
    expect(ds.points[0]?.blobs).toEqual(['sheet-saved', '/c/:name/'])
  })

  test('another origin is refused; GET is not allowed', async () => {
    const ds = dataset()
    expect(
      (
        await handleUsage(post('{"path":"/"}', { origin: 'https://evil.example' }), ds, {
          site: 's'
        })
      ).status
    ).toBe(403)
    expect((await handleUsage(new Request(`${SITE}${USAGE_PATH}`), ds, { site: 's' })).status).toBe(
      405
    )
    const bare = post('{"path":"/"}', {})
    bare.headers.delete('origin')
    expect((await handleUsage(bare, ds, { site: 's' })).status).toBe(403)
    expect(ds.points).toEqual([])
  })

  test("a same-origin beacon with Origin null is the site's own", async () => {
    const ds = dataset()
    const nullOrigin = post('{"path":"/"}', { origin: 'null', 'sec-fetch-site': 'same-origin' })
    expect((await handleUsage(nullOrigin, ds, { site: 's' })).status).toBe(204)
    expect(ds.points).toHaveLength(1)
    const forged = post('{"path":"/"}', {
      origin: 'https://evil.example',
      'sec-fetch-site': 'same-origin'
    })
    expect((await handleUsage(forged, ds, { site: 's' })).status).toBe(403)
  })

  test('a streamed body is read up to the cap: counted when small, refused past it', async () => {
    const ds = dataset()
    const stream = (text: string) =>
      new Request(`${SITE}${USAGE_PATH}`, {
        method: 'POST',
        body: new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode(text))
            c.close()
          }
        }),
        headers: { origin: SITE }
      })
    expect((await handleUsage(stream('{"path":"/build/"}'), ds, { site: 's' })).status).toBe(204)
    expect(ds.points[0]?.blobs).toEqual(['view', '/build/'])
    expect(
      (await handleUsage(stream(`{"path":"/${'a'.repeat(2000)}"}`), ds, { site: 's' })).status
    ).toBe(413)
    expect(ds.points).toHaveLength(1)
  })

  test('a body that says too much, or an odd length, is refused', async () => {
    const ds = dataset()
    expect(
      (await handleUsage(post('{}', { origin: SITE, 'content-length': '5000' }), ds, { site: 's' }))
        .status
    ).toBe(413)
    const odd = post('{}', { origin: SITE, 'content-length': 'abc' })
    expect((await handleUsage(odd, ds, { site: 's' })).status).toBe(413)
    expect(ds.points).toEqual([])
  })

  test('junk and oversized bodies count nothing', async () => {
    const ds = dataset()
    expect((await handleUsage(post('not json'), ds, { site: 's' })).status).toBe(204)
    expect(
      (await handleUsage(post(JSON.stringify({ path: `/${'a'.repeat(2000)}` })), ds, { site: 's' }))
        .status
    ).toBe(413)
    expect((await handleUsage(post('{"path":3}'), ds, { site: 's' })).status).toBe(204)
    expect((await handleUsage(post('null'), ds, { site: 's' })).status).toBe(204)
    expect((await handleUsage(post('[1]'), ds, { site: 's' })).status).toBe(204)
    expect(ds.points).toEqual([])
  })
})

test('optedOut honours Global Privacy Control and Do Not Track', () => {
  expect(optedOut({ globalPrivacyControl: true } as unknown as Navigator)).toBe(true)
  expect(optedOut({ doNotTrack: '1' } as unknown as Navigator)).toBe(true)
  expect(optedOut({ doNotTrack: null } as unknown as Navigator)).toBe(false)
})
