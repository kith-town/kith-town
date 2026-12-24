/**
 * Link preview images, drawn ahead at build. Satori lays a site's template out
 * as SVG and resvg rasterises it to PNG, both in Node: a site hands the result
 * to the integration's `previews`, which writes every image into the build and
 * draws one on request in dev. Nothing here runs in a Worker, so a preview
 * never costs a request anything.
 *
 * The kit owns the drawing; each site owns its look: its template (`draw`),
 * its fonts and its colours. `satori` and `@resvg/resvg-js` are optional peers,
 * loaded only when the first image is drawn.
 */

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { Previews, PreviewSite } from './files'

/** The size Discord, Slack, iMessage and X show a large link card at. */
export const PREVIEW_WIDTH = 1200
export const PREVIEW_HEIGHT = 630

/** A font Satori lays text in: the file's bytes (woff or ttf, not woff2). */
export interface PreviewFont {
  readonly name: string
  readonly data: ArrayBuffer | Uint8Array
  readonly weight?: 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900
  readonly style?: 'normal' | 'italic'
}

/** One element of a template: `h()` and `img()` make them, and so does a React element. */
export interface PreviewNode {
  readonly type: unknown
  readonly props: object
}

/** A child of `h()`: `false`, `null` and `undefined` are left out, so `cond && node` works. */
export type PreviewChild = PreviewNode | string | number | false | null | undefined

/** Inline CSS, as Satori reads it: flexbox, no classes, no stylesheet. */
export type PreviewStyle = Readonly<Record<string, string | number | undefined>>

/** An element, without JSX: `h('div', { display: 'flex' }, 'text', child)`. */
export function h(type: string, style: PreviewStyle, ...children: PreviewChild[]): PreviewNode {
  const kept = children.filter(child => child !== false && child !== null && child !== undefined)
  return { type, props: { style, children: kept } }
}

/** An image of a fixed size; `src` is a data URI (`dataUri`) or an absolute URL. */
export function img(
  src: string,
  width: number,
  height: number = width,
  style: PreviewStyle = {}
): PreviewNode {
  return { type: 'img', props: { src, width, height, style: { width, height, ...style } } }
}

/** Bytes or text as a data URI, to put an image or SVG straight into a template. */
export function dataUri(mime: string, data: Uint8Array | string): string {
  return `data:${mime};base64,${Buffer.from(data).toString('base64')}`
}

/**
 * A file out of an installed package, read as bytes, resolved from `from` (the
 * site's `import.meta.url`): `packageFile('@fontsource/montserrat/files/montserrat-latin-400-normal.woff', import.meta.url)`.
 */
export function packageFile(specifier: string, from: string | URL): Uint8Array {
  return readFileSync(createRequire(from).resolve(specifier))
}

/** A site's look: its fonts and how one preview is drawn. */
export interface PreviewTemplate<P> {
  /** The fonts the template names. A function is called once, on the first image. */
  readonly fonts: readonly PreviewFont[] | (() => readonly PreviewFont[])
  /** One preview as a tree of elements, `PREVIEW_WIDTH` by `PREVIEW_HEIGHT` unless set below. */
  draw(preview: P): PreviewNode | Promise<PreviewNode>
  readonly width?: number
  readonly height?: number
}

type Satori = typeof import('satori').default
type Resvg = typeof import('@resvg/resvg-js')

let engines: Promise<{ satori: Satori; resvg: Resvg }> | undefined

/** Satori and resvg, imported once; a missing one says what to install. */
function loadEngines(): Promise<{ satori: Satori; resvg: Resvg }> {
  engines ??= Promise.all([import('satori'), import('@resvg/resvg-js')]).then(
    ([satori, resvg]) => ({ satori: satori.default, resvg }),
    (error: unknown) => {
      engines = undefined
      throw new Error(
        "Link previews need satori and @resvg/resvg-js: add both to the site's devDependencies",
        { cause: error }
      )
    }
  )
  return engines
}

/** An SVG as PNG bytes, `width` wide, rasterised off the main thread. */
async function rasterise(svg: string, width: number): Promise<Uint8Array> {
  const { resvg } = await loadEngines()
  const image = await resvg.renderAsync(svg, { fitTo: { mode: 'width', value: width } })
  return image.asPng()
}

/**
 * A mask image (the shape in its alpha) filled with one colour, as a PNG data
 * URI: what CSS `mask` does on the site, which Satori can't.
 */
export async function tint(
  image: Uint8Array,
  mime: string,
  color: string,
  width: number,
  height: number = width
): Promise<string> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}"><filter id="t"><feFlood flood-color="${color}"/><feComposite in2="SourceAlpha" operator="in"/></filter><image width="${width}" height="${height}" xlink:href="${dataUri(mime, image)}" filter="url(#t)"/></svg>`
  return dataUri('image/png', await rasterise(svg, width))
}

/** Draws one preview to PNG bytes with a site's template. */
export function previewRenderer<P>(
  template: PreviewTemplate<P>
): (preview: P) => Promise<Uint8Array> {
  const width = template.width ?? PREVIEW_WIDTH
  const height = template.height ?? PREVIEW_HEIGHT
  let fonts: PreviewFont[] | undefined
  return async preview => {
    const { satori } = await loadEngines()
    fonts ??= [...(typeof template.fonts === 'function' ? template.fonts() : template.fonts)]
    const tree = await template.draw(preview)
    const svg = await satori(tree as Parameters<Satori>[0], {
      width,
      height,
      fonts: fonts as Parameters<Satori>[1]['fonts']
    })
    return rasterise(svg, width)
  }
}

/** The part of a Playwright (or Puppeteer-like) page `pageShots` uses. */
export interface ShotPage {
  /** Loads a page; Playwright's answers the response, whose `ok()` must be true. */
  goto(
    url: string,
    options?: { readonly timeout?: number }
  ): Promise<{ ok(): boolean; status(): number } | null>
  waitForSelector(
    selector: string,
    options?: { readonly timeout?: number; readonly state?: 'attached' }
  ): Promise<unknown>
  evaluate(script: string): Promise<unknown>
  screenshot(options: {
    readonly type: 'png'
    readonly clip: {
      readonly x: number
      readonly y: number
      readonly width: number
      readonly height: number
    }
  }): Promise<Uint8Array>
  close(): Promise<void>
}

/** The part of a browser `pageShots` uses: Playwright's `chromium.launch()` is one. */
export interface ShotBrowser {
  newPage(options: {
    readonly viewport: { readonly width: number; readonly height: number }
  }): Promise<ShotPage>
  close(): Promise<void>
}

/** How a site's own page draws its previews, for `pageShots`. */
export interface PageShotOptions<P> {
  /** Every preview: its served path and what it shows. */
  readonly list: () => Iterable<readonly [path: string, preview: P]>
  /** Starts the browser, once, on the first preview: the site picks it (`chromium.launch()`). */
  readonly browser: () => Promise<ShotBrowser>
  /** The page, by path, that draws one preview: `/og-card/?schema=chassis&item=mule`. */
  path(preview: P): string
  /**
   * A selector that matches once the page has drawn this preview, and only
   * this one: required with `redraw`, where `body` would match the page before
   * it redraws. Default `body`.
   */
  ready?(preview: P): string
  /**
   * A script that redraws an open page with another preview, without loading
   * it again: a page that holds heavy data loads it once per lane. Only a page
   * at the same path (query aside) is redrawn; any other is loaded.
   */
  redraw?(preview: P): string
  /** How long a page may take to load, and a preview to be ready, in ms. Default 30 000. */
  readonly timeout?: number
  /**
   * How many more times a preview that never got ready is drawn, each on a
   * newly loaded page: a page loaded while the build machine is busy can fail
   * to start (a script that never loads). Default 1.
   */
  readonly retries?: number
  readonly width?: number
  readonly height?: number
  /** How many are drawn at once in a build. Default 8. */
  readonly concurrency?: number
}

/**
 * Waits for the page's fonts, and its eager images to load and decode (a
 * redraw has no load event), for at most `ms`: a lazy image never decodes.
 */
const settled = (ms: number): string =>
  `Promise.race([document.fonts.ready.then(() => Promise.all([...document.images].filter(i => i.loading !== 'lazy').map(i => i.decode().catch(() => undefined)))), new Promise(r => setTimeout(r, ${ms}))]).then(() => true)`

/** A page that answered an error: drawing it again cannot help. */
class Missing extends Error {}

/**
 * Previews photographed from the site's own pages at build: the build serves
 * its output on a local port, a browser opens the page that draws each
 * preview, and the top-left `width` by `height` is the image. For a look that
 * a text layout engine can't draw, because the page's own parts draw it.
 */
export function pageShots<P>(options: PageShotOptions<P>): Previews<P> {
  const width = options.width ?? PREVIEW_WIDTH
  const height = options.height ?? PREVIEW_HEIGHT
  const timeout = options.timeout ?? 30_000
  const retries = Math.max(0, Math.floor(options.retries ?? 1))
  if (options.redraw && !options.ready)
    throw new Error('pageShots: redraw needs ready, a selector only the redrawn preview matches')
  let browser: Promise<ShotBrowser> | undefined
  /** Bumped by `close()`: a page that finishes drawing after it is closed, not kept. */
  let generation = 0
  /** Open pages no lane is using, each with the page (address, query aside) it holds. */
  const idle: { page: ShotPage; holds: string }[] = []

  const open = (): Promise<ShotBrowser> => {
    browser ??= options.browser().catch((error: unknown) => {
      browser = undefined
      throw error
    })
    return browser
  }

  /** Draws once: on an idle page (redrawn when it holds the same path), or on a new one when `fresh`. */
  const draw = async (preview: P, url: URL, fresh: boolean): Promise<Uint8Array> => {
    const started = generation
    const holds = `${url.origin}${url.pathname}`
    const reused = options.redraw && !fresh ? idle.findIndex(open => open.holds === holds) : -1
    const held = reused === -1 ? undefined : idle.splice(reused, 1)[0]
    const page =
      held?.page ??
      (fresh ? undefined : idle.pop()?.page) ??
      (await (await open()).newPage({ viewport: { width, height } }))
    try {
      if (held && options.redraw) await page.evaluate(options.redraw(preview))
      else {
        const response = await page.goto(url.href, { timeout })
        // A missing or failing page would be photographed as a picture of its error.
        if (response && !response.ok())
          throw new Missing(
            `pageShots: ${url.href} answered ${response.status()} (the page must be prerendered: the build serves only its static output)`
          )
      }
      // In the DOM is enough: a marker on <html>, or a body whose card is positioned, has no box.
      await page.waitForSelector(options.ready?.(preview) ?? 'body', { timeout, state: 'attached' })
      await page.evaluate(settled(timeout))
      const png = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width, height } })
      if (started === generation) idle.push({ page, holds })
      else await page.close().catch(() => undefined)
      return png
    } catch (error) {
      // A page that failed may be in any state: it is never used again.
      await page.close().catch(() => undefined)
      throw error
    }
  }

  const render = async (preview: P, site: PreviewSite): Promise<Uint8Array> => {
    // The path is the site's: under Astro's base when there is one.
    const url = new URL(options.path(preview).replace(/^\//, ''), site.url)
    // A hash change is no navigation: the page would still show the last preview.
    if (url.hash !== '') throw new Error(`pageShots: ${url.href} has a #fragment; use a query`)
    for (let attempt = 0; ; attempt++) {
      try {
        return await draw(preview, url, attempt > 0)
      } catch (error) {
        // A missing page stays missing, and a closed run draws nothing more.
        if (error instanceof Missing || attempt >= retries || !browser) throw error
      }
    }
  }

  return {
    list: options.list,
    render,
    pages: true,
    ...(options.concurrency === undefined ? {} : { concurrency: options.concurrency }),
    close: async () => {
      generation++
      const started = browser
      browser = undefined
      idle.length = 0
      if (started) await (await started).close()
    }
  }
}
