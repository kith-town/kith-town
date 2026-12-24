import { describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serveDir } from '../src/files'
import {
  dataUri,
  h,
  img,
  pageShots,
  PREVIEW_HEIGHT,
  PREVIEW_WIDTH,
  packageFile,
  previewRenderer,
  type ShotBrowser,
  type ShotPage,
  tint
} from '../src/og'

const FONT = packageFile(
  '@fontsource/schibsted-grotesk/files/schibsted-grotesk-latin-400-normal.woff',
  import.meta.url
)

/** A PNG's width and height, from its IHDR chunk. */
function pngSize(png: Uint8Array): [number, number] {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  return [view.getUint32(16), view.getUint32(20)]
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47]

describe('h and img', () => {
  test('h leaves out false, null and undefined children', () => {
    expect(h('div', { display: 'flex' }, 'a', false, null, undefined, 0)).toEqual({
      type: 'div',
      props: { style: { display: 'flex' }, children: ['a', 0] }
    })
  })

  test('img sets its size on the element and its style', () => {
    expect(img('data:x', 40, 20, { borderRadius: 4 })).toEqual({
      type: 'img',
      props: {
        src: 'data:x',
        width: 40,
        height: 20,
        style: { width: 40, height: 20, borderRadius: 4 }
      }
    })
  })

  test('dataUri encodes text and bytes alike', () => {
    expect(dataUri('text/plain', 'hi')).toBe('data:text/plain;base64,aGk=')
    expect(dataUri('text/plain', new Uint8Array([104, 105]))).toBe('data:text/plain;base64,aGk=')
  })
})

describe('previewRenderer', () => {
  const template = {
    fonts: () => [{ name: 'Grotesk', data: FONT, weight: 400 as const }],
    draw: (title: string) =>
      h(
        'div',
        {
          width: '100%',
          height: '100%',
          display: 'flex',
          background: '#123',
          color: '#fff',
          fontFamily: 'Grotesk'
        },
        title
      )
  }

  test('draws a PNG at the large card size', async () => {
    const png = await previewRenderer(template)('Lantern light')
    expect([...png.slice(0, 4)]).toEqual(PNG_SIGNATURE)
    expect(pngSize(png)).toEqual([PREVIEW_WIDTH, PREVIEW_HEIGHT])
  })

  test('a template may set its own size, and loads its fonts once', async () => {
    let loaded = 0
    const render = previewRenderer({
      ...template,
      fonts: () => {
        loaded += 1
        return template.fonts()
      },
      width: 600,
      height: 315
    })
    await render('One')
    expect(pngSize(await render('Two'))).toEqual([600, 315])
    expect(loaded).toBe(1)
  })
})

describe('tint', () => {
  test('fills a mask with one colour as a PNG data URI', async () => {
    const mask = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#000"/></svg>'
    )
    const uri = await tint(mask, 'image/svg+xml', '#ff0000', 8)
    expect(uri.startsWith('data:image/png;base64,')).toBe(true)
    const png = Buffer.from(uri.slice('data:image/png;base64,'.length), 'base64')
    expect(pngSize(png)).toEqual([8, 8])
  })
})

describe('pageShots', () => {
  /** A browser that records what each page was asked to do. */
  function fakeBrowser() {
    const log: string[] = []
    let pages = 0
    let launched = 0
    let closed = 0
    const browser: ShotBrowser = {
      newPage: async ({ viewport }) => {
        const id = ++pages
        log.push(`new ${id} ${viewport.width}x${viewport.height}`)
        const page: ShotPage = {
          goto: async url => {
            log.push(`${id} goto ${url}`)
            return {
              ok: () => !url.includes('missing'),
              status: () => (url.includes('missing') ? 404 : 200)
            }
          },
          waitForSelector: async selector => {
            if (selector === '#broken') throw new Error('never ready')
            log.push(`${id} ready ${selector}`)
          },
          evaluate: async script => {
            if (!script.startsWith('Promise.race')) log.push(`${id} run ${script}`)
          },
          screenshot: async ({ clip }) => new Uint8Array([id, clip.width / 100, clip.height / 10]),
          close: async () => void log.push(`${id} closed`)
        }
        return page
      },
      close: async () => void closed++
    }
    return {
      log,
      launch: async () => {
        launched++
        return browser
      },
      counts: () => ({ launched, closed })
    }
  }

  const SITE = { url: 'http://127.0.0.1:9000/' }

  test('loads the page once, redraws in place, and closes the browser at the end', async () => {
    const fake = fakeBrowser()
    const shots = pageShots({
      list: () => [],
      browser: fake.launch,
      path: (item: string) => `/card/?item=${item}`,
      ready: item => `[data-item="${item}"]`,
      redraw: item => `draw(${JSON.stringify(item)})`
    })
    expect(shots.pages).toBe(true)
    expect([...(await shots.render('mule', SITE))]).toEqual([1, 12, 63])
    await shots.render('hauler', SITE)
    expect(fake.log).toEqual([
      'new 1 1200x630',
      '1 goto http://127.0.0.1:9000/card/?item=mule',
      '1 ready [data-item="mule"]',
      '1 run draw("hauler")',
      '1 ready [data-item="hauler"]'
    ])
    await shots.close?.()
    expect(fake.counts()).toEqual({ launched: 1, closed: 1 })
  })

  test('without redraw, every preview loads its own page; a failed page is closed, not reused', async () => {
    const fake = fakeBrowser()
    const shots = pageShots({
      list: () => [],
      browser: fake.launch,
      path: (item: string) => `/card/${item}/`,
      ready: item => (item === 'bad' ? '#broken' : 'body'),
      width: 600,
      height: 300
    })
    await expect(shots.render('bad', SITE)).rejects.toThrow('never ready')
    await shots.render('good', SITE)
    await shots.render('also', SITE)
    await expect(shots.render('missing', SITE)).rejects.toThrow(
      '/card/missing/ answered 404 (the page must be prerendered'
    )
    // A page that never gets ready is drawn once more on a new page; a 404 is not.
    expect(fake.log).toEqual([
      'new 1 600x300',
      '1 goto http://127.0.0.1:9000/card/bad/',
      '1 closed',
      'new 2 600x300',
      '2 goto http://127.0.0.1:9000/card/bad/',
      '2 closed',
      'new 3 600x300',
      '3 goto http://127.0.0.1:9000/card/good/',
      '3 ready body',
      '3 goto http://127.0.0.1:9000/card/also/',
      '3 ready body',
      '3 goto http://127.0.0.1:9000/card/missing/',
      '3 closed'
    ])
  })

  test('a redrawn page that never gets ready is drawn again on a newly loaded page', async () => {
    const log: string[] = []
    let pages = 0
    let fails = 1
    const shots = pageShots({
      list: () => [],
      browser: async () => ({
        newPage: async () => {
          const id = ++pages
          return {
            goto: async (url: string) => {
              log.push(`${id} goto ${url}`)
              return null
            },
            waitForSelector: async (selector: string) => {
              if (selector === '#hauler' && fails-- > 0) throw new Error('never ready')
              log.push(`${id} ready ${selector}`)
            },
            evaluate: async (script: string) => {
              if (!script.startsWith('Promise.race')) log.push(`${id} run ${script}`)
            },
            screenshot: async () => new Uint8Array([id]),
            close: async () => void log.push(`${id} closed`)
          }
        },
        close: async () => undefined
      }),
      path: (p: string) => `/card/?item=${p}`,
      ready: p => `#${p}`,
      redraw: p => `show(${JSON.stringify(p)})`
    })
    await shots.render('mule', SITE)
    expect([...(await shots.render('hauler', SITE))]).toEqual([2])
    expect(log).toEqual([
      '1 goto http://127.0.0.1:9000/card/?item=mule',
      '1 ready #mule',
      '1 run show("hauler")',
      '1 closed',
      '2 goto http://127.0.0.1:9000/card/?item=hauler',
      '2 ready #hauler'
    ])
  })

  test('retries: 0 draws once', async () => {
    const fake = fakeBrowser()
    const shots = pageShots({
      list: () => [],
      browser: fake.launch,
      path: (item: string) => `/card/${item}/`,
      ready: () => '#broken',
      retries: 0
    })
    await expect(shots.render('bad', SITE)).rejects.toThrow('never ready')
    expect(fake.log.filter(line => line.includes('goto'))).toHaveLength(1)
  })
})

describe('pageShots, more', () => {
  const SITE = { url: 'http://127.0.0.1:9000/srd/' }
  const page = (log: string[], id: number): ShotPage => ({
    goto: async url => {
      log.push(`${id} goto ${url}`)
      return null
    },
    waitForSelector: async () => undefined,
    evaluate: async script => {
      if (!script.startsWith('Promise.race')) log.push(`${id} run ${script}`)
    },
    screenshot: async () => new Uint8Array([id]),
    close: async () => undefined
  })

  test('a page that finishes after close() is closed, not kept for the next browser', async () => {
    const log: string[] = []
    let pages = 0
    let release = (): void => undefined
    const shots = pageShots({
      list: () => [],
      browser: async () => ({
        newPage: async () => {
          const id = ++pages
          return {
            ...page(log, id),
            waitForSelector: () => new Promise<void>(resolve => (release = resolve)),
            close: async () => void log.push(`${id} closed`)
          }
        },
        close: async () => undefined
      }),
      path: (p: string) => `/card/${p}/`
    })
    const drawing = shots.render('slow', SITE)
    await Bun.sleep(1)
    await shots.close?.()
    release()
    await drawing
    expect(log).toContain('1 closed')
    const next = shots.render('next', SITE)
    await Bun.sleep(1)
    release()
    await next
    expect(log.at(-1)).toBe('2 goto http://127.0.0.1:9000/srd/card/next/')
  })

  test('a path with a #fragment is refused', async () => {
    const shots = pageShots({
      list: () => [],
      browser: async () => ({ newPage: async () => page([], 1), close: async () => undefined }),
      path: (p: string) => `/card/#${p}`
    })
    await expect(shots.render('mule', SITE)).rejects.toThrow('has a #fragment')
  })

  test('redraw needs ready', () => {
    expect(() =>
      pageShots({
        list: () => [],
        browser: async () => ({}) as ShotBrowser,
        path: () => '/',
        redraw: () => ''
      })
    ).toThrow('redraw needs ready')
  })

  test("paths sit under the site's base, and a page is redrawn only for its own path", async () => {
    const log: string[] = []
    let pages = 0
    const shots = pageShots({
      list: () => [],
      browser: async () => ({
        newPage: async () => page(log, ++pages),
        close: async () => undefined
      }),
      path: (p: string) => (p === 'home' ? '/og-home/' : `/og-card/?item=${p}`),
      ready: p => `#${p}`,
      redraw: p => `show(${JSON.stringify(p)})`
    })
    await shots.render('mule', SITE)
    await shots.render('home', SITE)
    await shots.render('hauler', SITE)
    expect(log).toEqual([
      '1 goto http://127.0.0.1:9000/srd/og-card/?item=mule',
      '1 goto http://127.0.0.1:9000/srd/og-home/',
      '1 goto http://127.0.0.1:9000/srd/og-card/?item=hauler'
    ])
  })
})

describe('serveDir', () => {
  test("serves a build under its base: files, folders' index.html, 404s, and survives a bad address", async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kithtown-serve-'))
    await mkdir(join(dir, 'card'), { recursive: true })
    await writeFile(join(dir, 'card', 'index.html'), '<title>card</title>')
    await writeFile(join(dir, 'a.css'), 'p{}')
    const served = await serveDir(dir, '/srd')
    try {
      expect(served.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/srd\/$/)
      const get = (path: string) => fetch(new URL(path, served.url))
      expect(await (await get('card/')).text()).toBe('<title>card</title>')
      expect(await (await get('card')).text()).toBe('<title>card</title>')
      await writeFile(join(dir, 'flat.html'), '<title>flat</title>')
      expect(await (await get('flat/')).text()).toBe('<title>flat</title>')
      const css = await get('a.css')
      expect(css.headers.get('content-type')).toBe('text/css; charset=utf-8')
      expect((await get('/a.css')).status).toBe(404)
      expect((await get('missing/')).status).toBe(404)
      expect((await get('bad%E0.png')).status).toBe(400)
      expect((await get('card/')).status).toBe(200)
    } finally {
      await served.close()
      await rm(dir, { recursive: true, force: true })
    }
  })
})
