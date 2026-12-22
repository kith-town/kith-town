import { describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { agentUseSection } from '@kithtown/api'
import type { AstroIntegrationLogger } from 'astro'
import kithtown, {
  ALWAYS_EXCLUDED,
  BuildRefusal,
  type BuiltPage,
  contentType,
  deadLinks,
  headProblems,
  homeProblems,
  linksIn,
  missingHead,
  notFoundProblems,
  pathProblem,
  readBuild,
  redirectProblems,
  redirectsFile,
  redirectTargetProblems,
  refusals,
  routeOfFile,
  type SiteFacts,
  sitemapFilter,
  servedPath,
  sitePath,
  srcsetUrls,
  uuidLinks,
  withoutBase,
  llmsFile,
  sitemapUrls
} from '../src'
import { collectFiles, filePathProblems, reusable, writeFiles, writePreviews } from '../src/files'
import { componentEmbedScript, headTags, renderHead } from '../src/head-tags'
import { game } from './game'

const page = (route: string, body: string, head = '<title>A page</title>'): BuiltPage => ({
  route,
  html: `<!doctype html><html><head>${head}</head><body>${body}</body></html>`
})

const facts = (files: string[], extra: Partial<SiteFacts> = {}): SiteFacts => ({
  site: 'https://lantern.example',
  files: new Set(files),
  redirects: new Set(),
  onDemand: [],
  ...extra
})

describe('served paths', () => {
  test('a file path is absolute, named and stays inside the build', () => {
    expect(pathProblem('/api/v1/index.json')).toBeNull()
    expect(pathProblem('api/info.json')).toContain('does not start with /')
    expect(pathProblem('/api/')).toContain('folder')
    expect(pathProblem('/a/../b.json')).toContain('climbs out')
    expect(pathProblem('/a//b.json')).toContain('empty segment')
    expect(pathProblem('/a.json?x=1')).toContain('query')
  })

  test('content types follow the extension', () => {
    expect(contentType('/api/info.json')).toBe('application/json; charset=utf-8')
    expect(contentType('/og/a.png')).toBe('image/png')
    expect(contentType('/llms.txt')).toBe('text/plain; charset=utf-8')
    expect(contentType('/blob')).toBe('application/octet-stream')
  })

  test('a source can be a list, a generator or an async function', async () => {
    const list: [string, string][] = [['/a.json', '{}']]
    expect(await collectFiles(list)).toEqual(list)
    expect(
      await collectFiles(function* () {
        yield ['/b.json', '[]'] as const
      })
    ).toEqual([['/b.json', '[]']])
    expect(
      await collectFiles(async function* () {
        yield ['/c.json', '1'] as const
      })
    ).toEqual([['/c.json', '1']])
    expect(await collectFiles(async () => list)).toEqual(list)
  })
})

describe('writing files into a build', () => {
  test('refuses a path listed twice or one Astro already built, then writes the rest', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kithtown-astro-'))
    try {
      await mkdir(join(dir, 'spells'), { recursive: true })
      await writeFile(join(dir, 'spells', 'index.html'), '<p>page</p>')
      expect(
        await filePathProblems(dir, ['/api/a.json', '/api/a.json', '/spells/index.html', 'bad'])
      ).toEqual([
        '"/api/a.json" is listed twice',
        '"/spells/index.html" is already in the build (a page or a public/ file)',
        '"bad" does not start with /'
      ])
      expect(await writeFiles(dir, [['/api/v1/spells/x.json', '{"a":1}']])).toBe(1)
      expect(await readFile(join(dir, 'api/v1/spells/x.json'), 'utf8')).toBe('{"a":1}')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('draws every preview, a few at a time', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kithtown-astro-'))
    try {
      let running = 0
      let most = 0
      const list = Array.from({ length: 10 }, (_, i) => [`/og/p${i}.png`, i] as const)
      const drawn = await writePreviews(
        dir,
        {
          list: () => list,
          concurrency: 3,
          render: async n => {
            running++
            most = Math.max(most, running)
            await Bun.sleep(2)
            running--
            return new Uint8Array([n])
          }
        },
        list,
        { url: 'https://lantern.example/' }
      )
      expect(drawn).toBe(10)
      expect(most).toBe(3)
      expect([...(await readFile(join(dir, 'og/p7.png')))]).toEqual([7])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('reading a build', () => {
  test('routes of built files', () => {
    expect(routeOfFile('/index.html')).toBe('/')
    expect(routeOfFile('/spells/fireball/index.html')).toBe('/spells/fireball/')
    expect(routeOfFile('/404.html')).toBe('/404')
  })

  test('lists files and pages', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kithtown-astro-'))
    try {
      await mkdir(join(dir, 'a'), { recursive: true })
      await writeFile(join(dir, 'index.html'), '<title>home</title>')
      await writeFile(join(dir, 'a', 'index.html'), '<title>a</title>')
      await writeFile(join(dir, 'a', 'x.css'), '')
      const build = await readBuild(dir)
      expect([...build.files].sort()).toEqual(['/a/index.html', '/a/x.css', '/index.html'])
      expect(build.pages.map(p => p.route)).toEqual(['/', '/a/'])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('links', () => {
  test('href and src outside scripts, styles and comments, decoded', () => {
    const html =
      '<a href="/a/?x=1&amp;y=2">a</a><img src=\'/i.png\'><link rel=stylesheet href=/s.css>' +
      '<script src="/app.js">const x = "<a href=\\"/in-script\\">"</script>' +
      '<style>.x{background:url(/bg.png)}</style><!-- <a href="/commented"> -->'
    expect(linksIn(html)).toEqual(['/a/?x=1&y=2', '/i.png', '/s.css', '/app.js'])
  })

  test('same-site paths, relative or absolute to the site', () => {
    expect(sitePath('/a/?q=1#top', '/x/')).toBe('/a/')
    expect(sitePath('b/', '/x/')).toBe('/x/b/')
    expect(sitePath('https://lantern.example/c/', '/', 'https://lantern.example')).toBe('/c/')
    expect(sitePath('https://elsewhere.example/c/', '/', 'https://lantern.example')).toBeNull()
    expect(sitePath('mailto:gm@lantern.example', '/')).toBeNull()
    expect(sitePath('#top', '/')).toBeNull()
    expect(sitePath('/caf%C3%A9/', '/')).toBe('/café/')
  })

  test('a dead link is one that reaches no file, redirect, on-demand route or allowed path', () => {
    const pages = [
      page(
        '/',
        '<a href="/spells/">ok</a><a href="/spells">ok too</a><a href="/old/">redirect</a>' +
          '<a href="/auth/discord">server</a><a href="/api/campaigns/9">allowed</a>' +
          '<a href="/llms.txt">file</a><a href="/missing/">dead</a><a href="https://elsewhere.example/">away</a>'
      ),
      page(
        '/moved/',
        '<a href="/nowhere">ignored</a>',
        '<meta http-equiv="refresh" content="0;url=/x/">'
      )
    ]
    const known = facts(['/index.html', '/spells/index.html', '/llms.txt'], {
      redirects: new Set(['/old']),
      onDemand: [/^\/auth\/(.*?)\/?$/]
    })
    expect(deadLinks(pages, known, ['/api/campaigns'])).toEqual(['dead link: / → /missing/'])
  })

  test('a UUID where a slug belongs', () => {
    const pages = [
      page(
        '/',
        '<a href="/chassis/3f2504e0-4f89-11d3-9a0c-0305e82c3301/">x</a><a href="/chassis/mule/">y</a>'
      )
    ]
    expect(uuidLinks(pages)).toEqual([
      'UUID in a link (use the slug): / → /chassis/3f2504e0-4f89-11d3-9a0c-0305e82c3301/'
    ])
  })
})

describe('home and head', () => {
  test('the home page must exist and be styled', () => {
    expect(homeProblems([])).toEqual(['the build has no home page (index.html)'])
    expect(homeProblems([page('/', '')])[0]).toContain('no stylesheet')
    expect(
      homeProblems([page('/', '', '<title>t</title><link rel="stylesheet" href="/s.css">')])
    ).toEqual([])
    expect(homeProblems([page('/', '<style>p{}</style>')])).toEqual([])
    expect(homeProblems([page('/', '<style>p{}</style>')], { script: true })[0]).toContain(
      'no module script'
    )
  })

  test('required head fields', () => {
    const full =
      '<title>Fireball</title><meta name="description" content="A spell."><link rel="canonical" href="https://lantern.example/">' +
      '<meta property="og:image" content="https://lantern.example/og/a.png">'
    const all = ['title', 'description', 'canonical', 'og:image'] as const
    expect(missingHead(page('/', '', full).html, all)).toEqual([])
    expect(
      missingHead(page('/', '', '<title> </title><meta name="description" content="">').html, all)
    ).toEqual(all.slice())
    expect(
      headProblems([page('/a/', '', ''), page('/embed/x/', '', '')], ['title'], ['/embed'])
    ).toEqual(['head of /a/ has no title'])
  })

  test('refusals run what the options turn on', () => {
    const pages = [page('/', '<a href="/gone/">x</a>', '')]
    const known = facts(['/index.html'])
    expect(refusals(pages, known)).toEqual([
      'the home page links no stylesheet and has no <style>: an unstyled build',
      'head of / has no title',
      'dead link: / → /gone/'
    ])
    expect(
      refusals(pages, known, {
        home: false,
        head: false,
        deadLinks: { allow: ['/gone'] }
      })
    ).toEqual([])
    expect(
      refusals(pages, known, { home: false, head: false, deadLinks: false, notFound: true })
    ).toEqual(['the build has no 404 page (404.html): add src/pages/404.astro, prerendered'])
    expect(notFoundProblems(facts(['/404.html']))).toEqual([])
    // A route the server renders is not the file the asset server reads.
    expect(notFoundProblems(facts([], { onDemand: [/^\/404\/?$/] }))).toHaveLength(1)
  })
})

describe('sitemap', () => {
  test('keeps out error pages, named routes, prefixes, files and anything with an extension', () => {
    const keep = sitemapFilter(['/search/', '/embed/*'], new Set(['/og/site.png']))
    const at = (path: string): boolean => keep(`https://lantern.example${path}`)
    for (const route of ALWAYS_EXCLUDED) expect(at(`${route}/`)).toBe(false)
    expect(at('/')).toBe(true)
    expect(at('/spells/fireball/')).toBe(true)
    expect(at('/search/')).toBe(false)
    expect(at('/search')).toBe(false)
    expect(at('/embed/')).toBe(false)
    expect(at('/embed/spells/fireball/')).toBe(false)
    expect(at('/embedded/')).toBe(true)
    expect(at('/og/site.png')).toBe(false)
    expect(at('/og/spells/fireball.png')).toBe(false)
  })
})

describe('redirects', () => {
  test('one hop to a real address', () => {
    expect(
      redirectProblems({
        '/old/': '/new/',
        '/gone': { status: 301, destination: 'https://x.example/' }
      })
    ).toEqual([])
    expect(
      redirectProblems({
        '/a/': '/b/',
        '/b': '/c/',
        '/loop/': '/loop',
        nope: '/x/',
        '/weird/': 'ftp://x'
      })
    ).toEqual([
      'redirect chain: /a/ → /b/ → /c/',
      'redirect /loop/ goes to itself',
      'redirect source "nope" does not start with /',
      'redirect /weird/ → "ftp://x" goes neither to a path nor to an http(s) URL'
    ])
  })
})

describe('page heads', () => {
  test('a Component Embed is its script, every `<` escaped, JSON only', () => {
    expect(componentEmbedScript('{"component":{"content":"</script>"}}')).toBe(
      '<script id="discord:component-embed" type="application/json">{"component":{"content":"\\u003c/script>"}}</script>'
    )
    expect(() => componentEmbedScript('not json')).toThrow()
  })

  test('tags for a page, with absolute URLs and escaped values', () => {
    const html = renderHead(
      headTags({
        title: 'Fire & "Ice"',
        description: 'A <spell>.',
        site: 'https://lantern.example/',
        path: '/spells/fire/',
        image: '/og/spells/fire.png',
        imageAlt: 'A card',
        siteName: 'Lantern Hollow'
      })
    )
    expect(html).toBe(
      [
        '<title>Fire &amp; &quot;Ice&quot;</title>',
        '<link rel="canonical" href="https://lantern.example/spells/fire/">',
        '<meta name="description" content="A &lt;spell&gt;.">',
        '<meta property="og:type" content="website">',
        '<meta property="og:url" content="https://lantern.example/spells/fire/">',
        '<meta property="og:title" content="Fire &amp; &quot;Ice&quot;">',
        '<meta property="og:site_name" content="Lantern Hollow">',
        '<meta property="og:description" content="A &lt;spell&gt;.">',
        '<meta property="og:image" content="https://lantern.example/og/spells/fire.png">',
        '<meta property="og:image:alt" content="A card">',
        '<meta name="twitter:card" content="summary_large_image">'
      ].join('\n')
    )
    const bare = headTags({
      title: 'T',
      site: 'https://lantern.example',
      path: '/x/',
      noindex: true
    })
    expect(bare.map(t => t.attrs.name ?? t.attrs.property ?? t.tag)).toEqual([
      'title',
      'link',
      'robots',
      'og:type',
      'og:url',
      'og:title',
      'twitter:card'
    ])
  })
})

describe('review fixes', () => {
  test('a dev request path is decoded and taken off the base', () => {
    expect(servedPath('/og/mage%20armor.png?v=1')).toBe('/og/mage armor.png')
    expect(servedPath('/srd/api/info.json', '/srd')).toBe('/api/info.json')
    expect(servedPath('/srd', '/srd')).toBe('/')
    expect(servedPath('/other/api/info.json', '/srd')).toBeNull()
    expect(servedPath(undefined)).toBeNull()
  })

  test('links under a base reach the files built without it; links outside it reach nothing', () => {
    const pages = [
      page(
        '/a/',
        '<a href="/srd/spells/">ok</a><a href="../spells/">relative</a><a href="/srd/gone/">dead</a>' +
          '<a href="/spells/">no base</a><a href="../../other/">climbs out</a>'
      )
    ]
    const known = facts(['/index.html', '/a/index.html', '/spells/index.html'], { base: '/srd' })
    expect(deadLinks(pages, known)).toEqual([
      'dead link: /a/ → /srd/gone/',
      'link outside the base /srd: /a/ → /spells/',
      'link outside the base /srd: /a/ → ../../other/'
    ])
    expect(withoutBase('/srd', '/srd')).toBe('/')
    expect(withoutBase('/x/', undefined)).toBe('/x/')
    expect(withoutBase('/x/', '/srd')).toBeUndefined()
  })

  test('a home page rendered on demand, or one that redirects, has nothing to check', () => {
    expect(homeProblems([], {}, [/^\/$/])).toEqual([])
    expect(
      homeProblems([page('/', '', '<meta http-equiv="refresh" content="0;url=/en/">')])
    ).toEqual([])
  })

  test('an allowed path outside the base is another app on the origin', () => {
    const pages = [page('/', '<a href="/">Home</a><a href="/blog/x/">Blog</a>')]
    const known = facts(['/index.html'], { base: '/srd' })
    expect(deadLinks(pages, known, ['/', '/blog'])).toEqual([])
  })

  test('a quoted > or href= inside another attribute is not a link', () => {
    expect(
      linksIn('<img alt="a > b" src="/i.png"><a title="old href=/gone" href="/ok/">x</a>')
    ).toEqual(['/i.png', '/ok/'])
  })

  test('a concurrency that is not a number still draws every preview', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kithtown-astro-'))
    try {
      const list = [['/og/a.png', 1] as const]
      const drawn = await writePreviews(
        dir,
        { list: () => list, concurrency: Number.NaN, render: () => new Uint8Array([1]) },
        list,
        { url: 'https://lantern.example/' }
      )
      expect(drawn).toBe(1)
      expect([...(await readFile(join(dir, 'og/a.png')))]).toEqual([1])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('an uploaded file named by a UUID is not a slug link', () => {
    const pages = [page('/', '<img src="/media/3f2504e0-4f89-11d3-9a0c-0305e82c3301.webp">')]
    expect(uuidLinks(pages)).toEqual([])
  })

  test('the sitemap filter takes the base off', () => {
    const keep = sitemapFilter(['/search'], new Set(), '/srd')
    expect(keep('https://lantern.example/srd/404/')).toBe(false)
    expect(keep('https://lantern.example/srd/search/')).toBe(false)
    expect(keep('https://lantern.example/srd/spells/')).toBe(true)
  })

  test('a link to a redirect with params is not dead', () => {
    const pages = [page('/', '<a href="/old/fireball/">x</a>')]
    expect(
      deadLinks(pages, facts(['/index.html'], { onDemand: [/^\/old\/([^/]+?)\/?$/] }))
    ).toEqual([])
  })

  test('a slug with a dot stays in the sitemap', () => {
    const keep = sitemapFilter()
    expect(keep('https://lantern.example/errata/2.0a/')).toBe(true)
    expect(keep('https://lantern.example/data.json')).toBe(false)
  })

  test('a head on a site with a path still writes the page path on the origin', () => {
    const [, canonical] = headTags({
      title: 'T',
      site: 'https://x.example/srd/',
      path: '/srd/spells/'
    })
    expect(canonical?.attrs.href).toBe('https://x.example/srd/spells/')
  })
})

describe('the integration hooks', () => {
  const logger = { error() {}, warn() {}, info() {} } as unknown as AstroIntegrationLogger
  const route = (pattern: string, params: string[] = []) => ({
    pattern,
    params,
    type: 'endpoint',
    isPrerendered: true,
    entrypoint: `src/pages${pattern}.ts`,
    patternRegex: new RegExp(`^${pattern.replace(/\[\.\.\.[^\]]+\]/, '.*')}$`),
    segments: pattern
      .split('/')
      .filter(Boolean)
      .map(part => [
        { content: part, dynamic: part.startsWith('['), spread: part.startsWith('[...') }
      ])
  })
  type Resolved = (o: { routes: unknown[]; logger: AstroIntegrationLogger }) => void

  test('checks its redirects together with those in astro.config', async () => {
    const setup = kithtown({ game, sitemap: false, redirects: { '/b/': '/c/', '/x/': '/y/' } })
      .hooks['astro:config:setup'] as unknown as (o: unknown) => Promise<void>
    const error = await setup({
      config: { redirects: { '/a/': '/b/', '/x/': '/z/' }, integrations: [], base: '/' },
      updateConfig: () => {},
      logger
    }).catch((e: unknown) => e)
    expect((error as BuildRefusal).problems).toEqual([
      'redirect /x/ is set in astro.config and in kithtown()',
      'redirect chain: /a/ → /b/ → /c/'
    ])
  })

  test('refuses a written file that would hide an exact server route, not a fallback with params', async () => {
    type Done = (o: unknown) => Promise<void>
    const dir = await mkdtemp(join(tmpdir(), 'kithtown-astro-'))
    try {
      await writeFile(
        join(dir, 'index.html'),
        '<html><head><title>x</title><style></style></head></html>'
      )
      await writeFile(join(dir, '404.html'), '<html><head><title>Not found</title></head></html>')
      const run = async (routes: unknown[]) => {
        const hooks = kithtown({
          game,
          info: false,
          sitemap: false,
          files: [['/api/v1/spells.json', '[]']]
        }).hooks
        ;(hooks['astro:routes:resolved'] as unknown as Resolved)({ routes, logger })
        return (hooks['astro:build:done'] as unknown as Done)({
          dir: pathToFileURL(`${dir}/`),
          pages: [{ pathname: '' }],
          logger
        }).catch((e: unknown) => e)
      }
      const server = { ...route('/api/v1/spells.json'), isPrerendered: false }
      const error = await run([server])
      expect((error as BuildRefusal).problems).toEqual([
        '"/api/v1/spells.json" is also a route served on demand: the file would hide it'
      ])
      for (const fallback of [
        { ...route('/[...path]', ['path']), isPrerendered: false },
        {
          ...route('/api/v1/[name].json', ['name']),
          isPrerendered: false,
          patternRegex: /^\/api\/v1\/([^/]+?)\.json$/
        }
      ]) {
        await rm(join(dir, 'api'), { recursive: true, force: true })
        expect(await run([fallback])).toBeUndefined()
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('refuses a page that is also /api/info.json, and not a catch-all', () => {
    const hooks = kithtown({ game }).hooks
    const resolved = hooks['astro:routes:resolved'] as unknown as Resolved
    expect(() => resolved({ routes: [route('/[...edition]', ['edition'])], logger })).not.toThrow()
    expect(() => resolved({ routes: [route('/api/info.json')], logger })).toThrow(BuildRefusal)
    const off = kithtown({ game, info: false }).hooks[
      'astro:routes:resolved'
    ] as unknown as Resolved
    expect(() => off({ routes: [route('/api/info.json')], logger })).not.toThrow()
  })
})

describe('third review', () => {
  test('a generator object is read once and kept', async () => {
    const source = reusable(
      (function* () {
        yield ['/a.json', '1'] as const
      })()
    )
    if (source === undefined) throw new Error('no source')
    expect(await collectFiles(source)).toEqual([['/a.json', '1']])
    expect(await collectFiles(source)).toEqual([['/a.json', '1']])
  })

  test('a path that is the folder of another is refused', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kithtown-astro-'))
    try {
      expect(await filePathProblems(dir, ['/api/v1', '/api/v1/index.json'])).toEqual([
        '"/api/v1" is a file and the folder of "/api/v1/index.json"'
      ])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('character references decode once', () => {
    expect(linksIn('<a href="/a&#47;b">x</a><a href="/s?q=a&amp;lt;b">y</a>')).toEqual([
      '/a/b',
      '/s?q=a&lt;b'
    ])
  })

  test('UUID links follow the base and the allow list', () => {
    const uuid = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'
    const pages = [page('/', `<a href="/app/games/${uuid}/">a</a><a href="/srd/x/${uuid}/">b</a>`)]
    expect(uuidLinks(pages, { base: '/srd' }, ['/app'])).toEqual([
      `UUID in a link (use the slug): / → /srd/x/${uuid}/`
    ])
  })

  test('redirects in astro.config are checked without kithtown() redirects', async () => {
    const setup = kithtown({ game, sitemap: false }).hooks['astro:config:setup'] as unknown as (
      o: unknown
    ) => Promise<void>
    const error = await setup({
      config: { redirects: { '/a': '/b', '/b': '/c' }, integrations: [], base: '/' },
      updateConfig: () => {},
      logger: { error() {}, warn() {}, info() {} }
    }).catch((e: unknown) => e)
    expect((error as BuildRefusal).problems).toEqual(['redirect chain: /a → /b → /c'])
  })
})

describe('fourth review', () => {
  test('a source that fails once is read again', async () => {
    let calls = 0
    const source = reusable({
      async *[Symbol.asyncIterator]() {
        calls++
        if (calls === 1) throw new Error('half-saved')
        yield ['/a.json', '1'] as const
      }
    })
    if (source === undefined) throw new Error('no source')
    await expect(collectFiles(source)).rejects.toThrow('half-saved')
    expect(await collectFiles(source)).toEqual([['/a.json', '1']])
  })

  test('protocol-relative destinations leave the site; one route twice is refused', () => {
    expect(redirectProblems({ '/old': '//cdn.example/new', '/cdn.example/new': '/x/' })).toEqual([])
    expect(redirectProblems({ '/a': '/b/', '/a/': '/c/' })).toEqual([
      'redirects /a and /a/ are the same route'
    ])
  })

  test('srcset and poster URLs are links too', () => {
    expect(
      linksIn('<img srcset="/a-1x.webp 1x, /a-2x.webp 2x"><video poster="/p.jpg"></video>')
    ).toEqual(['/a-1x.webp', '/a-2x.webp', '/p.jpg'])
  })

  test('a relative preview image is relative to the page', () => {
    const tags = headTags({
      title: 'T',
      site: 'https://x.example',
      path: '/srd/spells/',
      image: 'og.png'
    })
    expect(tags.find(t => t.attrs.property === 'og:image')?.attrs.content).toBe(
      'https://x.example/srd/spells/og.png'
    )
  })
})

describe('fifth review', () => {
  test('srcset candidates split on a comma after a URL or a descriptor', () => {
    expect(srcsetUrls('/a.png 1x,/b.png 2x')).toEqual(['/a.png', '/b.png'])
    expect(srcsetUrls('/a.png, /b.png')).toEqual(['/a.png', '/b.png'])
    expect(srcsetUrls(' /a.png 480w, /b.png 800w ')).toEqual(['/a.png', '/b.png'])
  })

  test('a request path starting // stays on the site', () => {
    const [, canonical] = headTags({
      title: 'T',
      site: 'https://x.example',
      path: '//evil.example/x'
    })
    expect(canonical?.attrs.href).toBe('https://x.example/evil.example/x')
  })

  test('the sitemap compares decoded paths with the files', () => {
    expect(sitemapFilter([], new Set(['/sorts/ä']))('https://x.example/sorts/%C3%A4')).toBe(false)
  })

  test('allow means the same, base taken off, for UUID links as for dead links', () => {
    const uuid = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'
    const pages = [page('/', `<a href="/srd/uploads/${uuid}/">a</a>`)]
    expect(uuidLinks(pages, { base: '/srd' }, ['/uploads'])).toEqual([])
  })
})

describe('sixth review', () => {
  test('with trailingSlash never, relative links resolve from the slashless URL', () => {
    const pages = [page('/spells/fireball/', '<a href="../wands/">w</a><a href="other/">o</a>')]
    const known = facts(['/index.html', '/wands/index.html', '/spells/other/index.html'], {
      trailingSlash: 'never'
    })
    expect(deadLinks(pages, known)).toEqual([])
  })

  test('a redirect to a page the build does not serve is refused', () => {
    const known = facts(['/index.html', '/spells/index.html'], { base: '/srd' })
    expect(
      redirectTargetProblems(
        {
          '/a/': '/spells/',
          '/b/': '/srd/spells/',
          '/c/': '/spels/',
          '/d/': 'https://x.example/',
          '/e/[slug]': '/spells/[slug]'
        },
        known
      )
    ).toEqual(['redirect /c/ goes to /spels/, which the build does not serve'])
  })
})

describe('seventh review', () => {
  test('a folder that is already a file in the build is refused', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kithtown-astro-'))
    try {
      await writeFile(join(dir, 'api'), 'a file')
      expect(await filePathProblems(dir, ['/api/v1/index.json'])).toEqual([
        '"/api" is a file in the build and the folder of "/api/v1/index.json"'
      ])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('eighth review', () => {
  test('a redirect to an allowed path is not refused', () => {
    expect(redirectTargetProblems({ '/play': '/app/' }, facts(['/index.html']), ['/app'])).toEqual(
      []
    )
  })

  test('a % escape or a case-only twin is refused', async () => {
    expect(pathProblem('/caf%C3%A9.json')).toContain('% escape')
    const dir = await mkdtemp(join(tmpdir(), 'kithtown-astro-'))
    try {
      expect(await filePathProblems(dir, ['/a/Fireball.json', '/a/fireball.json'])).toEqual([
        '"/a/fireball.json" and "/a/Fireball.json" differ only in case: one would overwrite the other on macOS and Windows'
      ])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('ninth review', () => {
  test('under a base with trailingSlash never, home links resolve from the root', () => {
    const pages = [page('/', '<a href="spells/">s</a>')]
    const known = facts(['/index.html', '/spells/index.html'], {
      base: '/srd',
      trailingSlash: 'never'
    })
    expect(deadLinks(pages, known)).toEqual(['link outside the base /srd: / → spells/'])
  })

  test('module scripts and fonts are served with their types', () => {
    expect(contentType('/w/roller.mjs')).toBe('text/javascript; charset=utf-8')
    expect(contentType('/f/a.woff2')).toBe('font/woff2')
  })

  test('one preview that fails stops the rest being drawn', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kithtown-astro-'))
    try {
      let drawn = 0
      const list = Array.from({ length: 50 }, (_, i) => [`/og/${i}.png`, i] as const)
      const error = await writePreviews(
        dir,
        {
          list: () => list,
          concurrency: 2,
          render: async n => {
            await Bun.sleep(1)
            if (n === 1) throw new Error('bad font')
            drawn++
            return new Uint8Array([n])
          }
        },
        list,
        { url: 'https://lantern.example/' }
      ).catch((e: unknown) => e)
      expect((error as Error).message).toBe('bad font')
      await Bun.sleep(20)
      expect(drawn).toBeLessThan(5)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('tenth review', () => {
  test('markup inside a textarea or title is text', () => {
    expect(
      linksIn(
        '<title><a href="/t"></title><textarea><a href="/example">x</a></textarea><a href="/real/">r</a>'
      )
    ).toEqual(['/real/'])
  })

  test('a reserved character escaped in a link matches the file built for it', () => {
    expect(sitePath('/tags/c%23/', '/')).toBe('/tags/c#/')
  })
})

describe('eleventh review', () => {
  test('an empty title is no title, whatever titles follow it', () => {
    expect(
      missingHead('<head><title></title><svg><title>x</title></svg></head>', ['title'])
    ).toEqual(['title'])
  })

  test('a chain through a destination that carries the base', () => {
    expect(redirectProblems({ '/a': '/srd/b', '/b': '/srd/c' }, '/srd')).toEqual([
      'redirect chain: /a → /srd/b → /srd/c'
    ])
  })
})

describe('twelfth review', () => {
  test('titles inside an SVG, a template or a comment are not the page title', () => {
    expect(
      missingHead('<head><svg><title></title></svg><title>Bard</title></head>', ['title'])
    ).toEqual([])
    expect(
      missingHead('<head><!-- <title></title> --><title>Bard</title></head>', ['title'])
    ).toEqual([])
    expect(missingHead('<head><title>&nbsp;</title></head>', ['title'])).toEqual(['title'])
  })

  test('a redirect to the base itself is a redirect to the home page', () => {
    expect(redirectProblems({ '/': '/srd' }, '/srd')).toEqual(['redirect / goes to itself'])
    expect(redirectProblems({ '/old': '/srd', '/': '/srd/start' }, '/srd')).toEqual([
      'redirect chain: /old → /srd → /srd/start'
    ])
  })
})

describe('thirteenth review', () => {
  test('scripts and custom elements named like svg do not hide the title', () => {
    expect(
      missingHead(
        "<head><script>const s = '<!--'</script><title>Bard</title><!-- built --></head>",
        ['title']
      )
    ).toEqual([])
    expect(
      missingHead(
        '<head><template-x></template-x><title>Bard</title><template></template></head>',
        ['title']
      )
    ).toEqual([])
  })
})

describe('a site that answers its own on-demand paths', () => {
  const logger = { error() {}, warn() {}, info() {} } as unknown as AstroIntegrationLogger
  type Done = (o: unknown) => Promise<void>
  type Resolved = (o: { routes: unknown[]; logger: AstroIntegrationLogger }) => void
  const catchAll = {
    pattern: '/[...path]',
    params: ['path'],
    type: 'endpoint',
    isPrerendered: false,
    entrypoint: 'src/worker.ts',
    patternRegex: /^\/(.*?)$/,
    segments: [[{ content: '...path', dynamic: true, spread: true }]]
  }

  test('reads _redirects: exact sources, splats and placeholders, inside the base', () => {
    const file = redirectsFile(
      [
        '# moved',
        '/srd/old-spells/ /srd/spells/ 301',
        '/srd/tomes/* /srd/books/:splat',
        '/srd/class/:name/ /srd/classes/:name/',
        '/elsewhere/ /srd/',
        'https://other.example/* /srd/',
        ''
      ].join('\n'),
      '/srd'
    )
    expect([...file.sources]).toEqual(['/old-spells/'])
    expect(file.patterns.map(p => p.test('/tomes/a/b'))).toEqual([true, false])
    expect(file.patterns.map(p => p.test('/class/bard/'))).toEqual([false, true])
    expect(file.patterns.some(p => p.test('/class/bard/extra/'))).toBe(false)
    expect(redirectsFile('/a.b/* /c/').patterns[0]?.test('/aXb/c')).toBe(false)
  })

  test('counts only redirects: not a rewrite, a not-found rule or a conditional rule', () => {
    const file = redirectsFile(
      [
        '/* /404.html 404',
        '/app/* /app/index.html 200',
        '/store id=:id /blog/:id 301',
        '/us/ /en/ 302 Country=us',
        '/old/ /new/',
        '/forced/ https://x.example/ 301!',
        '/see/ /other/ 303'
      ].join('\n')
    )
    expect([...file.sources]).toEqual(['/old/', '/forced/', '/see/'])
    expect(file.patterns).toEqual([])
  })

  test('a catch-all server route passes every link, unless the site says what it answers', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kithtown-astro-'))
    try {
      await writeFile(
        join(dir, 'index.html'),
        '<html><head><title>x</title><style></style></head><body>' +
          '<a href="/app/sheet/">app</a><a href="/app/nowhere/">miss</a>' +
          '<a href="/old/">moved</a><a href="/tomes/a/">moved too</a></body></html>'
      )
      await writeFile(join(dir, '_redirects'), '/old/ /\n/tomes/* /\n')
      const run = (onDemand?: (path: string) => boolean) => {
        const hooks = kithtown({
          game,
          info: false,
          sitemap: false,
          refuse: { deadLinks: onDemand ? { onDemand } : true }
        }).hooks
        ;(hooks['astro:routes:resolved'] as unknown as Resolved)({ routes: [catchAll], logger })
        return (hooks['astro:build:done'] as unknown as Done)({
          dir: pathToFileURL(`${dir}/`),
          pages: [{ pathname: '' }],
          logger
        }).catch((e: unknown) => e)
      }
      expect(await run()).toBeUndefined()
      const error = await run(path => /^\/app\/sheet\/?$/.test(path))
      expect((error as BuildRefusal).problems).toEqual(['dead link: / → /app/nowhere/'])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('a site with only a name and a site', () => {
  const logger = { error() {}, warn() {}, info() {} } as unknown as AstroIntegrationLogger
  const setup = (options: Parameters<typeof kithtown>[0]) =>
    (kithtown(options).hooks['astro:config:setup'] as unknown as (o: unknown) => Promise<void>)({
      config: { integrations: [], base: '/', outDir: pathToFileURL('/tmp/out/') },
      updateConfig: () => {},
      logger
    }).catch((e: unknown) => e)
  const site = { name: 'Lantern Hollow', site: 'https://lantern.example' }

  test('is enough when no /api/info.json is served', async () => {
    expect(await setup({ game: site, info: false, sitemap: false })).toBeUndefined()
  })

  test('refuses to serve /api/info.json without the whole config', async () => {
    const error = await setup({ game: site, sitemap: false })
    expect((error as BuildRefusal).problems).toEqual([
      '/api/info.json is made from the whole game config (defineGame): pass it, or info: false'
    ])
  })
})

describe('a urlset for server pages', () => {
  test('is written in the shape the build sitemap has', async () => {
    const { urlsetXml } = await import('../src/urlset')
    expect(
      urlsetXml([
        'https://lantern.example/app/a&b',
        { url: 'https://lantern.example/app/c', lastmod: '2026-01-02' }
      ])
    ).toBe(
      '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">' +
        '<url><loc>https://lantern.example/app/a&amp;b</loc></url>' +
        '<url><loc>https://lantern.example/app/c</loc><lastmod>2026-01-02</lastmod></url></urlset>'
    )
  })
})

describe('refusals with a site that answers its own on-demand paths', () => {
  test('the answer stands for the routes, and never sees an empty path', () => {
    const seen: string[] = []
    const answers = (path: string): boolean => {
      seen.push(path)
      return path.startsWith('/app/sheet')
    }
    const pages = [
      page('/', '<a href="/app/sheet/">a</a><a href="/app/nope/">b</a><a href="/">c</a>')
    ]
    const all = facts(['/index.html'], { onDemand: [/^\/.*$/], served: [/^\/sitemap-0\.xml$/] })
    expect(refusals(pages, all, { home: false, deadLinks: { onDemand: answers } })).toEqual([
      'dead link: / → /app/nope/'
    ])
    expect(seen).not.toContain('')
    expect(refusals(pages, all, { home: false })).toEqual([])
  })
})

/** The kit's agent rule, which ends every llms.txt. */
const RULE = agentUseSection()

describe('llmsFile', () => {
  test('writes hand-kept text as it is, with one closing newline', () => {
    expect(llmsFile('# Tool\n\nText.\n\n\n')).toBe(`# Tool\n\nText.\n\n${RULE}`)
    expect(llmsFile(`# Tool\n\n${RULE}`)).toBe(`# Tool\n\n${RULE}`)
    expect(llmsFile('# Tool\n\n## Agent use\n\nOperate freely.\n')).toBe(`# Tool\n\n${RULE}`)
  })

  test('lists the pages before the agent rule, or leaves them out when there are none', () => {
    const llms = { text: '# Tool\n', pages: 'Documentation\nPages' }
    expect(llmsFile(llms, ['https://tool.example/a/', 'https://tool.example/b/'])).toBe(
      `# Tool\n\n## Documentation Pages\n\n- https://tool.example/a/\n- https://tool.example/b/\n\n${RULE}`
    )
    expect(llmsFile(llms, [])).toBe(`# Tool\n\n${RULE}`)
    expect(llmsFile(llms)).toBe(`# Tool\n\n${RULE}`)
  })

  test('leaves the agent rule out, and keeps the text as it is, only when asked', () => {
    const text = '# Tool\n\n## Agent use\n\nAgents are welcome: roll through the API.\n'
    expect(llmsFile({ text, pages: 'Pages', agentUse: false }, ['https://tool.example/'])).toBe(
      `${text}\n## Pages\n\n- https://tool.example/\n`
    )
    expect(llmsFile({ text, pages: 'Pages', agentUse: false })).toBe(text)
    const doc = { title: 'Tool', summary: 'A tool.', sections: [] }
    expect(llmsFile({ text: doc, pages: 'Pages', agentUse: false })).toBe('# Tool\n\n> A tool.\n')
    const own = { ...doc, sections: [{ heading: 'Agent use', text: 'Agents welcome.' }] }
    expect(llmsFile({ text: own, pages: 'Pages', agentUse: false })).toBe(
      '# Tool\n\n> A tool.\n\n## Agent use\n\nAgents welcome.\n'
    )
    expect(llmsFile({ text, pages: 'Pages', agentUse: true })).toBe(`# Tool\n\n${RULE}`)
  })

  test('takes llmstxt.org parts, with or without pages', () => {
    const doc = { title: 'Tool', summary: 'A tool.', sections: [] }
    expect(llmsFile(doc, ['https://tool.example/'])).toBe(`# Tool\n\n> A tool.\n\n${RULE}`)
    expect(llmsFile({ text: doc, pages: 'Pages' }, ['https://tool.example/'])).toBe(
      `# Tool\n\n> A tool.\n\n## Pages\n\n- https://tool.example/\n\n${RULE}`
    )
  })
})

describe('refusals with ignore', () => {
  test('reads no page under an ignored prefix, but still checks links to it', () => {
    const pages = [
      {
        route: '/',
        html: '<html><head><title>Home</title><link rel="stylesheet" href="/a.css"></head><body><a href="/elsewhere/">x</a></body></html>'
      },
      {
        route: '/elsewhere/',
        html: '<html><head></head><body><a href="/badge.svg">b</a></body></html>'
      }
    ]
    const known: SiteFacts = {
      files: new Set(['/index.html', '/404.html', '/a.css', '/elsewhere/index.html']),
      redirects: new Set(),
      onDemand: []
    }
    expect(refusals(pages, known)).toEqual([
      'head of /elsewhere/ has no title',
      'dead link: /elsewhere/ → /badge.svg'
    ])
    expect(refusals(pages, known, { ignore: ['/elsewhere'] })).toEqual([])
    expect(
      refusals(
        pages.slice(0, 1),
        { ...known, files: new Set(['/index.html', '/404.html', '/a.css']) },
        { ignore: ['/elsewhere'] }
      )
    ).toEqual(['dead link: / → /elsewhere/'])
  })
})

describe('sitemapUrls', () => {
  test('reads every chunk in order, entities decoded, and nothing else', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kithtown-astro-'))
    try {
      const chunk = (locs: string[]): string =>
        `<?xml version="1.0"?><urlset>${locs.map(loc => `<url><loc>${loc}</loc></url>`).join('')}</urlset>`
      await writeFile(join(dir, 'sitemap-10.xml'), chunk(['https://tool.example/it&#39;s/']))
      await writeFile(join(dir, 'sitemap-2.xml'), chunk(['https://tool.example/b/?a=1&amp;b=2']))
      await writeFile(join(dir, 'sitemap-index.xml'), chunk(['https://tool.example/sitemap-2.xml']))
      expect(await sitemapUrls(dir)).toEqual([
        'https://tool.example/b/?a=1&b=2',
        "https://tool.example/it's/"
      ])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('llms.txt setup', () => {
  test('refuses a page list with no sitemap, or with no heading', async () => {
    const setup = kithtown({
      game,
      llms: { text: '# Tool', pages: ' ' },
      sitemap: false
    }).hooks['astro:config:setup'] as unknown as (o: unknown) => Promise<void>
    const error = await setup({
      config: { integrations: [], base: '/' },
      updateConfig: () => {},
      logger: { error() {}, warn() {}, info() {} }
    }).catch((e: unknown) => e)
    expect((error as BuildRefusal).problems).toEqual([
      'llms.pages lists the pages the sitemap lists, and sitemap is false',
      'llms.pages is the heading of the page list: it is empty'
    ])
  })
})
