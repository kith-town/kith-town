import { afterAll, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** `apps/kith/bin/smoke`, against a stand-in Kith.town that can be broken a piece at a time. */
const ROOT = join(import.meta.dir, '..')

const PAGE = '<div id="root"></div><script type="module" src="/assets/main-abc_1.js"></script>'
const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html' } })
const WELL: Record<string, () => Response> = {
  '/': () => html(PAGE),
  '/sign-in/': () => html(PAGE),
  '/privacy': () => html('<h1>Privacy at Kith.town</h1>'),
  '/healthz': () => Response.json({ ok: true }),
  '/api/v1/session': () => Response.json({ signedIn: false }),
  '/api/v1/directory/campaigns': () => Response.json({ campaigns: [] }),
  '/assets/main-abc_1.js': () =>
    new Response('1', { headers: { 'content-type': 'text/javascript' } })
}
let site = WELL
const server = Bun.serve({
  port: 0,
  // As the live site does: an address with no page is the site with a 404, a missing file a plain one.
  fetch: request => {
    const { pathname } = new URL(request.url)
    const missing = pathname.includes('.') ? 'Not found' : PAGE
    return site[pathname]?.() ?? new Response(missing, { status: 404 })
  }
})
afterAll(() => server.stop(true))

async function smoke(
  over: Record<string, () => Response> = {},
  base = `http://localhost:${server.port}`
) {
  site = { ...WELL, ...over }
  const proc = Bun.spawn(['bash', join(ROOT, 'apps/kith/bin/smoke'), base], {
    env: { ...process.env, no_proxy: 'localhost' },
    stdout: 'pipe',
    stderr: 'pipe'
  })
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited
  ])
  return { out, code, failures: err.split('\n').filter(line => line.includes('FAIL')) }
}

describe('the live Kith.town smoke check', () => {
  test('passes when every page answers', async () => {
    const { code, failures, out } = await smoke()
    expect(failures).toEqual([])
    expect(code).toBe(0)
    expect(out.match(/ ok /g)).toHaveLength(9)
  })

  test('names a database that is gone, and still runs the rest', async () => {
    const { code, failures, out } = await smoke({
      '/healthz': () => Response.json({ ok: false }, { status: 503 })
    })
    expect(code).toBe(1)
    expect(failures).toEqual(['  FAIL the Worker and its database: wanted 200, got 503'])
    expect(out).toContain('ok   the front page')
  })

  test('names a site that says every address exists', async () => {
    const { code, failures } = await smoke({
      '/no-such-page': () => html(PAGE),
      '/assets/no-such-file.js': () => html(PAGE)
    })
    expect(code).toBe(1)
    expect(failures).toEqual([
      '  FAIL an address with no page: wanted 404, got 200',
      '  FAIL a missing script: wanted 404, got 200'
    ])
  })

  test('is not fooled by the front page answering for a missing script', async () => {
    const { code, failures } = await smoke({ '/assets/main-abc_1.js': () => html(PAGE) })
    expect(code).toBe(1)
    expect(failures[0]).toContain("the front page's script")
  })

  test('reports every check when nothing answers at all', async () => {
    const { code, failures } = await smoke({}, 'http://localhost:1')
    expect(code).toBe(1)
    expect(failures).toHaveLength(9)
    expect(failures[0]).toContain('got 000')
  })

  test('runs every day with no secrets, and its report judges it', () => {
    const text = readFileSync(join(ROOT, '.github/workflows/smoke-kith.yml'), 'utf8')
    const { jobs } = Bun.YAML.parse(text) as {
      jobs: Record<string, { if?: string; needs?: string[] }>
    }
    expect(text).toContain('run: apps/kith/bin/smoke')
    expect(text).toContain('schedule:')
    expect(text).not.toContain('secrets.')
    expect(jobs.smoke?.if).toBeUndefined()
    expect(jobs.report?.needs).toEqual(['smoke'])
  })
})
