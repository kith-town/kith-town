import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { agentUseSection } from '@kithtown/api'
import { build } from 'astro'
import kithtown, { BuildRefusal, type KithTownOptions } from '../src'
import { scriptHash } from '../src/headers'
import { game } from './game'

// No telemetry from a test build.
process.env.ASTRO_TELEMETRY_DISABLED = '1'

/** A site that is not a game's: a tool's docs. */
const tool = { name: 'Tool', site: 'https://tool.example' }

const ROOT = fileURLToPath(new URL('./fixture/', import.meta.url))
const outs: string[] = []
afterAll(() => Promise.all(outs.map(dir => rm(dir, { recursive: true, force: true }))))

const files = (): [string, string][] => [
  ['/api/v1/index.json', '{"collections":["spells"]}\n'],
  ['/api/v1/spells/lantern-light.json', '{"slug":"lantern-light"}\n']
]

/** Builds the invented fixture site with the integration; returns its output folder. */
async function buildSite(options: Partial<KithTownOptions<string>> = {}): Promise<string> {
  const outDir = await mkdtemp(join(tmpdir(), 'kithtown-astro-build-'))
  outs.push(outDir)
  await build({
    root: ROOT,
    outDir,
    logLevel: 'silent',
    output: 'static',
    trailingSlash: 'always',
    build: { format: 'directory' },
    integrations: [
      kithtown({
        game,
        info: { api: { version: 1, path: '/api/v1' } },
        llms: { title: 'Lantern Hollow', summary: 'An invented game.', sections: [] },
        files,
        previews: {
          list: () => [['/og/site.png', 'site']],
          render: (preview: string) => new TextEncoder().encode(`png:${preview}`)
        },
        redirects: { '/old-spells/': '/spells/lantern-light/' },
        sitemap: { exclude: ['/spells/*'] },
        ...options
      })
    ]
  })
  return outDir
}

const read = (dir: string, path: string): Promise<string> => readFile(join(dir, path), 'utf8')

describe('an Astro build with kithtown()', () => {
  test('writes info, llms.txt, the site files, previews, the sitemap and the redirect', async () => {
    const out = await buildSite()
    const info = JSON.parse(await read(out, 'api/info.json'))
    expect(info).toMatchObject({
      site: 'https://lantern.example',
      name: 'Lantern Hollow',
      game: { id: 'lantern-hollow', name: 'Lantern Hollow' },
      api: { version: 1, path: '/api/v1' },
      editions: ['1.0'],
      status: 'ok'
    })
    expect(await read(out, 'llms.txt')).toStartWith('# Lantern Hollow\n')
    expect(await read(out, 'api/v1/spells/lantern-light.json')).toBe('{"slug":"lantern-light"}\n')
    expect(await read(out, 'og/site.png')).toBe('png:site')
    expect(await read(out, 'old-spells/index.html')).toContain('/spells/lantern-light/')

    const home = await read(out, 'index.html')
    expect(home).toContain('<link rel="canonical" href="https://lantern.example/">')
    expect(home).toContain(
      '<meta property="og:image" content="https://lantern.example/og/site.png">'
    )

    const sitemaps = (await readdir(out)).filter(name => name.startsWith('sitemap'))
    expect(sitemaps.sort()).toEqual(['sitemap-0.xml', 'sitemap-index.xml'])
    const listed = await read(out, 'sitemap-0.xml')
    expect(listed).toContain('<loc>https://lantern.example/</loc>')
    expect(listed).not.toContain('/spells/')
    expect(listed).not.toContain('/404')
    expect(listed).not.toContain('/old-spells/')
  }, 60_000)

  test("a renderer that reads the site's pages gets the build served, then closed", async () => {
    let origin = ''
    let closed = 0
    const out = await buildSite({
      previews: {
        list: () => [['/og/site.png', '/spells/lantern-light/']],
        pages: true,
        render: async (page: string, site) => {
          origin = site.url
          const html = await (await fetch(new URL(page.slice(1), site.url))).text()
          return new TextEncoder().encode(
            html.includes('<title>') ? 'drawn from the page' : 'no page'
          )
        },
        close: () => void closed++
      }
    })
    expect(await read(out, 'og/site.png')).toBe('drawn from the page')
    expect(origin).toStartWith('http://127.0.0.1:')
    expect(closed).toBe(1)
    // The server is gone once the previews are drawn.
    await expect(fetch(origin)).rejects.toThrow()
  }, 60_000)

  test('a renderer that reads no pages is told the site and nothing is served', async () => {
    let origin = ''
    await buildSite({
      previews: {
        list: () => [['/og/site.png', 'site']],
        render: (_preview: string, site) => {
          origin = site.url
          return new Uint8Array([1])
        }
      }
    })
    expect(origin).toBe('https://lantern.example/')
  }, 60_000)

  test('refuses a dead link', async () => {
    const error = await buildSite({ files: () => files().slice(0, 1) }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(BuildRefusal)
    expect((error as BuildRefusal).problems).toEqual([
      'dead link: /spells/lantern-light/ → /api/v1/spells/lantern-light.json'
    ])
  }, 60_000)

  test('refuses a file that would replace a page', async () => {
    const error = await buildSite({ files: () => [...files(), ['/404.html', 'x']] }).catch(
      (e: unknown) => e
    )
    expect((error as BuildRefusal).problems).toEqual([
      '"/404.html" is already in the build (a page or a public/ file)'
    ])
  }, 60_000)

  test('a home page from public/ counts as the home page', async () => {
    const outDir = await mkdtemp(join(tmpdir(), 'kithtown-astro-build-'))
    outs.push(outDir)
    await build({
      root: fileURLToPath(new URL('./fixture-public/', import.meta.url)),
      outDir,
      logLevel: 'silent',
      integrations: [kithtown({ game, sitemap: false })]
    })
    expect(await read(outDir, 'api/info.json')).toContain('"lantern-hollow"')
  }, 60_000)

  test('notFound: true refuses a build with no 404 page', async () => {
    const outDir = await mkdtemp(join(tmpdir(), 'kithtown-astro-build-'))
    outs.push(outDir)
    const error = await build({
      root: fileURLToPath(new URL('./fixture-public/', import.meta.url)),
      outDir,
      logLevel: 'silent',
      integrations: [kithtown({ game, sitemap: false, refuse: { notFound: true } })]
    }).catch((e: unknown) => e)
    expect((error as BuildRefusal).problems).toEqual([
      'the build has no 404 page (404.html): add src/pages/404.astro, prerendered'
    ])
  }, 60_000)

  test('headers: the baseline goes into _headers; off by default', async () => {
    const plain = await buildSite()
    expect(await read(plain, '_headers').catch(() => null)).toBeNull()
    const out = await buildSite({ headers: { 'Permissions-Policy': false } })
    const text = await read(out, '_headers')
    expect(text).toContain('/*\n  Strict-Transport-Security: max-age=63072000; includeSubDomains\n')
    expect(text).toContain('X-Frame-Options: DENY')
    expect(text).not.toContain('Permissions-Policy')
  }, 60_000)

  test('csp: names every inline script the pages run in the CSP, by hash', async () => {
    const publicDir = await mkdtemp(join(tmpdir(), 'kithtown-astro-public-'))
    outs.push(publicDir)
    await writeFile(
      join(publicDir, '_headers'),
      "/*\n  Content-Security-Policy: default-src 'self'; script-src 'self'; object-src 'none'\n"
    )
    const outDir = await mkdtemp(join(tmpdir(), 'kithtown-astro-build-'))
    outs.push(outDir)
    const run = (csp: NonNullable<KithTownOptions['csp']>) =>
      build({
        root: ROOT,
        outDir,
        publicDir,
        logLevel: 'silent',
        output: 'static',
        trailingSlash: 'always',
        build: { format: 'directory' },
        // The fixture's links name the game's files, which this build leaves out.
        integrations: [kithtown({ game: tool, info: false, csp, headers: true, refuse: false })]
      })
    await run({ hashInlineScripts: true })
    const text = await read(outDir, '_headers')
    const home = await read(outDir, 'index.html')
    const rules = /<script type="speculationrules">([\s\S]*?)<\/script>/.exec(home)?.[1]
    expect(rules).toBeDefined()
    expect(text).toContain(`script-src 'self' ${scriptHash(rules ?? '')};`)
    expect(text).toContain('X-Frame-Options: DENY')
    // JSON-LD is data: never hashed.
    expect(text.match(/'sha256-/g)).toHaveLength(1)
    const error = await run({ hashInlineScripts: true, maxInlineScripts: 0 }).catch(
      (e: unknown) => e
    )
    expect((error as BuildRefusal).problems).toEqual([
      "1 distinct inline scripts (at most 0): load a page's own script by URL"
    ])
  }, 60_000)

  test('refuses a redirect chain before the build starts', async () => {
    const error = await buildSite({
      redirects: { '/a/': '/b/', '/b/': '/spells/lantern-light/' }
    }).catch((e: unknown) => e)
    expect((error as BuildRefusal).problems).toEqual([
      'redirect chain: /a/ → /b/ → /spells/lantern-light/'
    ])
  }, 60_000)

  test("a site with no game: llms.txt from its own text, with the sitemap's pages", async () => {
    const outDir = await mkdtemp(join(tmpdir(), 'kithtown-astro-build-'))
    outs.push(outDir)
    await build({
      root: ROOT,
      outDir,
      site: 'https://tool.example',
      logLevel: 'silent',
      trailingSlash: 'always',
      build: { format: 'directory' },
      redirects: { '/old-spells/': '/spells/lantern-light/' },
      integrations: [
        kithtown({
          game: tool,
          info: false,
          llms: { text: '# Tool\n\n> A tool.\n\n', pages: 'Pages' },
          replaces: ['/llms.txt'],
          sitemap: { exclude: ['/spells/*'] },
          refuse: { deadLinks: { allow: ['/api/'] } }
        }),
        // Adds, at setup, an integration that writes /llms.txt, as Starlight
        // does with starlight-page-actions: it lands after anything kithtown() added.
        {
          name: 'adds-a-writer',
          hooks: {
            'astro:config:setup': ({ updateConfig }) => {
              updateConfig({
                integrations: [
                  {
                    name: 'writes-llms',
                    hooks: {
                      'astro:build:done': async ({ dir }: { dir: URL }) => {
                        await writeFile(new URL('llms.txt', dir), 'theirs\n')
                      }
                    }
                  }
                ]
              })
            }
          }
        }
      ]
    })
    expect(await read(outDir, 'llms.txt')).toBe(
      `# Tool\n\n> A tool.\n\n## Pages\n\n- https://tool.example/\n\n${agentUseSection()}`
    )
    expect(await readdir(join(outDir, 'api')).catch(() => [])).toEqual([])
    expect(await read(outDir, 'sitemap-0.xml')).toContain('<loc>https://tool.example/</loc>')
  }, 60_000)

  test('refuses a file another integration wrote unless it is replaced', async () => {
    const error = await build({
      root: ROOT,
      outDir: await mkdtemp(join(tmpdir(), 'kithtown-astro-build-')),
      site: 'https://tool.example',
      logLevel: 'silent',
      integrations: [
        {
          name: 'writes-llms',
          hooks: {
            'astro:build:done': async ({ dir }) => {
              await writeFile(new URL('llms.txt', dir), 'theirs\n')
            }
          }
        },
        kithtown({ game: tool, info: false, llms: '# Tool\n', refuse: false })
      ]
    }).catch((e: unknown) => e)
    expect((error as BuildRefusal).problems).toEqual([
      '"/llms.txt" is already in the build (a page or a public/ file)'
    ])
  }, 60_000)

  test('refuses replaces naming a file the integration does not write', async () => {
    const error = await build({
      root: ROOT,
      outDir: await mkdtemp(join(tmpdir(), 'kithtown-astro-build-')),
      logLevel: 'silent',
      integrations: [kithtown({ game, replaces: ['/llms.txt'] })]
    }).catch((e: unknown) => e)
    expect((error as BuildRefusal).problems).toEqual([
      'replaces names "/llms.txt", which the integration does not write (it writes /api/info.json)'
    ])
  }, 60_000)

  test('refuses a file another integration writes over afterwards, unless it is replaced', async () => {
    const error = await build({
      root: ROOT,
      outDir: await mkdtemp(join(tmpdir(), 'kithtown-astro-build-')),
      site: 'https://tool.example',
      logLevel: 'silent',
      integrations: [
        kithtown({ game: tool, info: false, llms: '# Tool\n', refuse: { deadLinks: false } }),
        {
          name: 'writes-llms',
          hooks: {
            'astro:build:done': async ({ dir }) => {
              await writeFile(new URL('llms.txt', dir), 'theirs\n')
            }
          }
        }
      ]
    }).catch((e: unknown) => e)
    expect((error as BuildRefusal).problems).toEqual([
      `"/llms.txt" was written over by another integration: pass replaces: ['/llms.txt'] to keep the integration's`
    ])
  }, 60_000)
})
