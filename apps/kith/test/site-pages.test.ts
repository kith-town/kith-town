import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/http/app.ts'
import { HSTS } from '../src/http/site-page.ts'
import { isSitePage, SITE_PAGES } from '../src/site-pages.ts'
import headers from '../public/_headers?raw'
import router from '../web/src/router.tsx?raw'

const app = createApp()
const get = (path: string, init?: RequestInit) =>
  app.fetch(new Request(`https://kith.test${path}`, { redirect: 'manual', ...init }), env)

describe('the site’s pages', () => {
  it('are the router’s, each and no other', () => {
    const routes = [...router.matchAll(/getParentRoute: \(\) => (\w+),\s*path: '([^']+)'/g)].map(
      ([, parent, path]) =>
        parent === 'campaign' ? `/campaigns/$slug${path === '/' ? '' : path}` : path
    )
    const signIns = [...router.matchAll(/^ {4}\['(\/[\w-]+)', /gm)].map(([, path]) => path)
    expect(signIns).toHaveLength(6)
    // As many as the router makes, so none is written in a way this misses. The shell has no
    // address, and one call makes every sign-in page.
    expect(routes).toHaveLength(router.match(/createRoute\(\{/g)!.length - 2)
    const files = ['/how-to-use/$topic']
    expect(new Set([...SITE_PAGES, ...files])).toEqual(new Set([...routes, ...signIns]))
  })

  it.each([
    '/Campaigns',
    '/games/x/wiki',
    '/inbox/',
    '/tables/t1/',
    '/tables/t1/a/b',
    '/campaigns/x/wiki/y',
    '/invite/a.b'
  ])('has %s', path => expect(isSitePage(path)).toBe(true))
  it.each(['/nope', '/inbox/nope', '/campaigns/x/y/z/w', '/invite', '/how-to-use/nope'])(
    'has no %s',
    path => expect(isSitePage(path)).toBe(false)
  )
})

describe('an address with no file', () => {
  it.each(['/invite/abc', '/surveys/s1', '/sign-in/?to=/inbox', '/signed-in/'])(
    'answers %s with the site',
    async path => {
      const res = await get(path)
      expect(res.status).toBe(200)
      expect(await res.text()).toContain('id="root"')
    }
  )

  it.each(['/nope', '/how-to-use/nope', '/campaigns/x/y/z/w'])(
    'answers %s with the site and a 404',
    async path => {
      const res = await get(path, { headers: { 'if-none-match': '*' } })
      expect(res.status).toBe(404)
      expect(res.headers.get('etag')).toBeNull()
      expect(await res.text()).toContain('id="root"')
    }
  )

  it.each(['/assets/main-gone.js', '/nope.css', '/old.php'])(
    'answers %s with a plain 404',
    async path => {
      const res = await get(path)
      expect(res.status).toBe(404)
      expect(await res.text()).toBe('Not found')
    }
  )

  it('answers a page with a file of its own from it', async () => {
    for (const path of ['/inbox', '/about', '/how-to-use']) {
      const res = await get(path)
      expect(res.status).toBe(200)
      expect(await res.text()).toContain('id="root"')
    }
  })
})

describe('strict transport security', () => {
  it('is on every answer: the Worker’s and the files’', async () => {
    for (const path of ['/healthz', '/nope', '/api/v1/session', '/console', '/invite/abc'])
      expect((await get(path)).headers.get('strict-transport-security')).toBe(HSTS)
    expect(headers).toContain(`/*\n  Strict-Transport-Security: ${HSTS}\n`)
  })
})
