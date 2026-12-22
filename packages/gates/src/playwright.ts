/// <reference lib="dom" />

import type { BundleBudget, BundleTotals } from './budget'
import { bundleFindings } from './budget'

/**
 * The Kith.town half of a site's Playwright specs: what every kit site agrees
 * on that a generic preset cannot know. The preset itself (config, axe,
 * shot, gallery) is jrvs-works/ci's `jrvs-works-ci/playwright`; this adds
 *
 * - `kitSettled`: waits until an Astro page is what a reader sees (its
 *   eager and on-screen islands mounted, no loading skeleton, nothing
 *   `aria-busy`), for `scanPages({ settled: kitSettled })` and any spec;
 * - `needlessScroll`: the No needless scrolling rule (Jrvs), measured: a page
 *   scrolls only when its content demands it, and the footer sits in the flow
 *   at the foot of a short page, never fixed;
 * - `bundleBudget` and `timingBudget`: what a page may load and how long it
 *   may take, per site, measured in the browser against a production build.
 *
 * ```ts
 * import { kitSettled, needlessScroll } from '@kithtown/gates/playwright'
 * await kitSettled(page)
 * expect(await needlessScroll(page)).toEqual([])
 * ```
 *
 * Playwright stays the site's: the page is typed by the two calls used.
 */

/** The slice of a Playwright `Page` these helpers call. */
export interface KitPage {
  evaluate<R, A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>
  waitForTimeout(ms: number): Promise<void>
}

/** An island as `kitSettled` reads it. */
export interface IslandState {
  /** Its `client` directive: `load`, `idle`, `visible`, `interaction`, `only`… */
  client: string
  component: string
  /** Astro drops `ssr` once it has hydrated the island. */
  ssr: boolean
  /** A `[data-standin]` child still stands in for it. */
  standin: boolean
  /** `data-island-skipped`: never mounts on this load. */
  skipped: boolean
  /** Its content's box (an island is `display: contents`) meets the viewport. */
  onScreen: boolean
  /** For `client:media`, whether its query matches; true for every other directive. */
  mediaMatches: boolean
}

/** What `kitSettled` reads off the page each poll. */
export interface SettleState {
  ready: boolean
  islands: IslandState[]
  skeleton: boolean
  busy: boolean
}

/** Whether an island should have mounted by now: Astro's own directives, when their condition holds. */
function due(island: IslandState): boolean {
  if (island.skipped) return false
  switch (island.client) {
    case 'load':
    case 'idle':
    case 'only':
      return true
    case 'visible':
      return island.onScreen
    case 'media':
      return island.mediaMatches
    default:
      // A custom directive (`interaction`) waits on the reader: its server markup is the page.
      return false
  }
}

/** Why the page is not yet what a reader sees, or '' once it is. */
export function unsettledReason(state: SettleState): string {
  if (!state.ready) return 'the document is still loading'
  const waiting = state.islands
    .filter(due)
    .filter(i => i.ssr || i.standin)
    .map(i => i.component)
  if (waiting.length > 0) return `unmounted island(s): ${waiting.join(', ')}`
  if (state.skeleton) return 'a loading skeleton is still showing'
  return state.busy ? 'a region is still busy' : ''
}

/** Reads `SettleState` in the page. */
function readSettleState(): SettleState {
  // An island is `display: contents`: its own box is empty, its children's are the page.
  const boxes = (el: Element): DOMRect[] =>
    el.getClientRects().length > 0 ? [el.getBoundingClientRect()] : [...el.children].flatMap(boxes)
  const islands = [...document.querySelectorAll('astro-island')].map(el => {
    const query = el.getAttribute('opts')
    let media = ''
    try {
      media = query ? String(JSON.parse(query).value ?? '') : ''
    } catch {
      media = ''
    }
    return {
      client: el.getAttribute('client') ?? '',
      component: el.getAttribute('component-export') ?? '?',
      ssr: el.hasAttribute('ssr'),
      standin: el.querySelector(':scope > [data-standin]') !== null,
      skipped: el.hasAttribute('data-island-skipped'),
      onScreen: boxes(el).some(
        box => box.bottom >= 0 && box.top <= innerHeight && box.right >= 0 && box.left <= innerWidth
      ),
      mediaMatches:
        el.getAttribute('client') !== 'media' || (media !== '' && matchMedia(media).matches)
    }
  })
  return {
    ready: document.readyState === 'complete',
    islands,
    skeleton: document.querySelector('[role="status"][aria-label="Loading"]') !== null,
    busy: document.querySelector('[aria-busy="true"]') !== null
  }
}

/**
 * Resolves once `unsettledReason` is empty twice in a row, a frame apart;
 * throws with the reason after `timeout` ms (default 15000).
 */
export async function kitSettled(
  page: KitPage,
  { timeout = 15_000 }: { timeout?: number } = {}
): Promise<void> {
  const deadline = Date.now() + timeout
  let streak = 0
  let why = ''
  while (Date.now() < deadline) {
    why = unsettledReason(await page.evaluate(readSettleState, undefined))
    streak = why === '' ? streak + 1 : 0
    if (streak >= 2) return
    await page.waitForTimeout(50)
  }
  throw new Error(`the page did not settle within ${timeout} ms: ${why}`)
}

/** What `needlessScroll` measures, in CSS pixels. */
export interface ScrollState {
  viewportHeight: number
  scrollHeight: number
  /**
   * The footer's position (`static`, `fixed`…), its bottom edge, and the empty height under the
   * last thing drawn in it; or null without one.
   */
  footer: { position: string; bottom: number; room: number } | null
  /** The empty height between the last thing drawn and the footer, or the page's end without one. */
  mainRoom: number
}

/** What a page may ask of `needlessScroll`. */
export interface NeedlessScrollOptions {
  /**
   * The empty height, in pixels, that a page may leave above its footer. Left out, that is 160,
   * but only 48 where the rest is what makes the page scroll. `false` is for a page that fills
   * the window by design, such as `st-live` with nothing in it: its footer is still held.
   */
  room?: number | false
}

/** The most empty height a scrolling page may leave above its footer, in pixels: its blocks' padding. */
const PAGE_ROOM = 160
/** The padding a page or a footer may have under its content, in pixels, where that is what makes it scroll. */
const PAGE_FOOT = 48

/** Each way the page breaks the rule, or [] when it holds. 1px of rounding is allowed. */
export function needlessScrollFindings(
  state: ScrollState,
  { room }: NeedlessScrollOptions = {}
): string[] {
  const { footer, mainRoom } = state
  const found: string[] = []
  const over = state.scrollHeight - state.viewportHeight
  const scrolls = over > 1
  if (footer && (footer.position === 'fixed' || footer.position === 'sticky'))
    found.push(`the footer is ${footer.position}: it belongs in the flow`)
  // Too much room, or a page that would fit the screen with no more than any page's foot.
  if (
    scrolls &&
    room !== false &&
    (mainRoom > (room ?? PAGE_ROOM) + 1 || over < mainRoom - (room ?? PAGE_FOOT))
  )
    found.push(
      `the page scrolls ${over}px with ${Math.round(mainRoom)}px of nothing above ${footer ? 'the footer' : 'its end'}`
    )
  if (scrolls && footer && over < footer.room - PAGE_FOOT)
    found.push(
      `the page scrolls ${over}px, only over the ${Math.round(footer.room)}px of nothing at the foot of its footer`
    )
  if (!scrolls && footer && Math.abs(footer.bottom - state.viewportHeight) > 1)
    found.push(
      `a short page's footer ends at ${Math.round(footer.bottom)}px, not the foot of the screen (${state.viewportHeight}px)`
    )
  return found
}

/** Scrolls the page to its foot, and waits until the foot stays; the page's height then. */
async function goToFoot(): Promise<number> {
  // The browser lays out the sections it had skipped (`content-visibility`) as they are reached,
  // which can move the foot: go to it until it stays.
  for (let height = -1, still = 0, tries = 0; still < 3 && tries < 30; tries++) {
    scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
    await new Promise(requestAnimationFrame)
    still = document.documentElement.scrollHeight === height ? still + 1 : 0
    height = document.documentElement.scrollHeight
  }
  return document.documentElement.scrollHeight
}

/** Reads `ScrollState` in the page, and leaves it scrolled to the top. */
function readScrollState(): ScrollState {
  const root = document.documentElement
  /** Whether it is drawn at all; `display: contents` has no box, but its children do. */
  const shows = (el: Element): boolean =>
    el.checkVisibility() || getComputedStyle(el).display === 'contents'
  /** An element's box, or its children's with none of its own. */
  const boxOf = (el: Element): DOMRect => {
    if (getComputedStyle(el).display !== 'contents') return el.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(el)
    return range.getBoundingClientRect()
  }
  /** Whether a footer is on the page: one with no box of its own shows by what is in it. */
  const isShown = (el: Element): boolean => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return el.checkVisibility() || range.getClientRects().length > 0
  }
  const clear = (colour: string): boolean => /^transparent$|^rgba\(.*, 0\)$|\/ 0\)$/.test(colour)
  // The page's footer: the last one shown outside `main` and any article (a card's byline is not it).
  const footer =
    [...document.querySelectorAll('footer, st-footer')]
      .filter(f => !f.closest('main, article, section, aside') && isShown(f))
      .at(-1) ?? null
  /** Tags that draw with no text of their own. */
  const DRAWS =
    'img, svg, canvas, video, audio, iframe, object, embed, hr, progress, meter, button, input, select, textarea'

  /** A node's children as the page lays them out: through shadow roots and slots. */
  const childrenOf = (el: Element): Iterable<Node> => {
    // A picture is its own box, and a closed fold shows its summary alone.
    if (el instanceof SVGElement) return []
    if (el instanceof HTMLDetailsElement && !el.open) return el.querySelectorAll(':scope > summary')
    if (el.shadowRoot) return el.shadowRoot.childNodes
    const given = el instanceof HTMLSlotElement ? el.assignedNodes() : []
    return given.length > 0 ? given : el.childNodes
  }
  const pageTop = (el: Element): number => el.getBoundingClientRect().top + scrollY

  // Something stuck to the screen's top rides down with the scroll: its own place is where it starts.
  const starts = new Map<Element, number>()
  const findSticky = (el: Element): void => {
    const { position, top, bottom } = getComputedStyle(el)
    if (position === 'sticky' && top !== 'auto' && bottom === 'auto') starts.set(el, pageTop(el))
    for (const child of childrenOf(el)) if (child instanceof Element) findSticky(child)
  }

  /** Whether a box shows with nothing drawn in it: a ground or an edge. */
  const paints = (style: CSSStyleDeclaration): boolean =>
    style.backgroundImage !== 'none' ||
    !clear(style.backgroundColor) ||
    (['Top', 'Right', 'Bottom', 'Left'] as const).some(
      side =>
        Number.parseFloat(style[`border${side}Width`]) > 0 && !clear(style[`border${side}Color`])
    )
  /** The boxes of the art drawn in the flow before and after what an element holds. */
  const artOf = (el: Element): DOMRect[] =>
    (['::before', '::after'] as const).flatMap(part => {
      const style = getComputedStyle(el, part)
      const height = Number.parseFloat(style.height)
      const inFlow = style.position === 'static' || style.position === 'relative'
      if (['none', 'normal'].includes(style.content) || !inFlow || !(height > 0)) return []
      if (!paints(style)) return []
      const box = el.getBoundingClientRect()
      return [
        new DOMRect(box.x, part === '::before' ? box.y : box.bottom - height, box.width, height)
      ]
    })

  /** Where the last thing drawn in `within` ends, no lower than `end`; its own top with nothing drawn. */
  const lastDrawn = (within: Element, end: number): number => {
    let last = boxOf(within).top
    const draw = (boxes: Iterable<DOMRect>, floor: number, shift: number): boolean => {
      let drew = false
      for (const box of boxes) {
        // Off the side of the page, or a pixel (a control or words for a screen reader alone), is not seen.
        const shown =
          box.width > 0 &&
          box.height > 0 &&
          (box.width > 1 || box.height > 1) &&
          box.right > 0 &&
          box.left < innerWidth
        if (!shown || box.top + shift >= Math.min(floor, end)) continue
        drew = true
        last = Math.max(last, Math.min(box.bottom + shift, floor, end))
      }
      return drew
    }
    /**
     * `floors`: where the boxes that clip it end: for what is in the flow, and for what is placed
     * absolutely, which only a positioned box clips.
     */
    const visit = (
      el: Element,
      floors: { flow: number; placed: number },
      moved: number
    ): boolean => {
      if ((el === footer && within !== footer) || !shows(el)) return false
      const style = getComputedStyle(el)
      if (style.position === 'fixed') return false
      const start = starts.get(el)
      const shift = start === undefined ? moved : start - pageTop(el)
      let { flow, placed } = floors
      if (style.position === 'absolute') flow = placed
      // The body's overflow is the window's: it clips nothing.
      if (
        style.display !== 'contents' &&
        style.overflowY !== 'visible' &&
        el !== document.body &&
        !el.matches(DRAWS)
      ) {
        const box = el.getBoundingClientRect()
        if (box.width <= 1 && box.height <= 1) return false
        flow = Math.min(flow, box.bottom + shift)
      }
      if (style.position !== 'static' || style.transform !== 'none' || style.filter !== 'none')
        placed = flow
      const seen = style.visibility === 'visible'
      const children = [...childrenOf(el)].filter(
        child => child instanceof Element || (child instanceof Text && child.data.trim() !== '')
      )
      let drew = seen && el.matches(DRAWS) && draw(el.getClientRects(), flow, shift)
      for (const child of children) {
        if (child instanceof Element) drew = visit(child, { flow, placed }, shift) || drew
        else if (seen) {
          const range = document.createRange()
          range.selectNodeContents(child)
          drew = draw(range.getClientRects(), flow, shift) || drew
        }
      }
      // A painted box shows itself when nothing in it does.
      if (!drew && seen && paints(style)) drew = draw(el.getClientRects(), flow, shift)
      if (seen) drew = draw(artOf(el), flow, shift) || drew
      return drew
    }
    visit(within, { flow: Number.POSITIVE_INFINITY, placed: Number.POSITIVE_INFINITY }, 0)
    return last
  }

  scrollTo({ top: 0, behavior: 'instant' })
  findSticky(document.body)
  // Read at the foot, where a bar stuck to the screen's foot stands in its own place, not over the content.
  scrollTo({ top: root.scrollHeight, behavior: 'instant' })
  const foot = footer ? boxOf(footer) : undefined
  const end = foot?.top ?? root.scrollHeight - scrollY
  const mainRoom = end - lastDrawn(document.body, end)
  const footRoom = footer && foot ? foot.bottom - lastDrawn(footer, foot.bottom) : 0
  scrollTo({ top: 0, behavior: 'instant' })
  return {
    viewportHeight: innerHeight,
    scrollHeight: root.scrollHeight,
    footer: footer
      ? {
          position: getComputedStyle(footer).position,
          bottom: boxOf(footer).bottom,
          room: footRoom
        }
      : null,
    mainRoom
  }
}

/** The No needless scrolling findings for the page as it stands: [] when it holds. */
export async function needlessScroll(
  page: KitPage,
  options: NeedlessScrollOptions = {}
): Promise<string[]> {
  // What waited to be seen (a `client:visible` island) mounts at the foot, and can push it down to
  // more: go on until it stays. One that never mounts is read as it is.
  for (let height = -1, tries = 0; tries < 5; tries++) {
    const now = await page.evaluate(goToFoot, undefined)
    if (now === height) break
    height = now
    await kitSettled(page, { timeout: 5000 }).catch(() => undefined)
  }
  return needlessScrollFindings(await page.evaluate(readScrollState, undefined), options)
}

/** One script the page fetched: its URL and its uncompressed size. */
export interface ScriptEntry {
  name: string
  size: number
}

/** Reads every resource the page has fetched, from Resource Timing. */
function readScriptEntries(): ScriptEntry[] {
  return performance
    .getEntriesByType('resource')
    .filter(e => new URL(e.name).origin === location.origin)
    .map(e => ({
      name: e.name,
      // Uncompressed, so a budget does not move with the server's compression.
      size:
        (e as PerformanceResourceTiming).decodedBodySize ||
        (e as PerformanceResourceTiming).encodedBodySize
    }))
}

/** Where a site's built chunks live. Astro's default: `/_astro/`. */
export const ASTRO_ASSETS = '/_astro/'

/**
 * The totals of `entries` under `prefix` (same-origin `.js` only), each chunk counted once.
 */
export function totalsOf(
  entries: readonly ScriptEntry[],
  prefix: string = ASTRO_ASSETS
): BundleTotals {
  const seen = new Map<string, number>()
  for (const { name, size } of entries) {
    const path = URL.canParse(name) ? new URL(name).pathname : name
    if (!path.startsWith(prefix) || !path.endsWith('.js')) continue
    const file = path.slice(prefix.length)
    if (!seen.has(file)) seen.set(file, size)
  }
  const sizes = [...seen.values()]
  return {
    count: seen.size,
    bytes: sizes.reduce((sum, n) => sum + n, 0),
    names: [...seen.keys()],
    largest: sizes.length > 0 ? Math.max(...sizes) : 0
  }
}

/**
 * The page's JavaScript so far: every chunk under `prefix` it has fetched, from Resource Timing
 * rather than fetched again. Measure a production build: a dev server serves modules from
 * source, under no prefix, and every budget would pass on zero.
 */
export async function bundleTotals(
  page: KitPage,
  { prefix = ASTRO_ASSETS }: { prefix?: string } = {}
): Promise<BundleTotals> {
  return totalsOf(await page.evaluate(readScriptEntries, undefined), prefix)
}

/** The bundle budget's findings for the page as it stands: [] when it holds. */
export async function bundleBudget(
  page: KitPage,
  budget: BundleBudget & { prefix?: string }
): Promise<string[]> {
  const { prefix, ...limits } = budget
  return bundleFindings(await bundleTotals(page, prefix ? { prefix } : {}), limits)
}

/** A page load's timings, in milliseconds from the navigation's start. */
export interface PageTimings {
  /** The first byte of the document. */
  ttfb: number
  /** `DOMContentLoaded` done. */
  domContentLoaded: number
  /** `load` done. */
  load: number
  /** The largest contentful paint so far, or null where the browser reports none. */
  lcp: number | null
}

/** Reads `PageTimings` in the page. */
async function readTimings(): Promise<PageTimings> {
  const nav = performance.getEntriesByType('navigation')[0] as
    | PerformanceNavigationTiming
    | undefined
  // LCP entries reach only an observer: a buffered one hands over those already recorded.
  const lcp = await new Promise<number | null>(resolve => {
    try {
      new PerformanceObserver(list => resolve(list.getEntries().at(-1)?.startTime ?? null)).observe(
        {
          type: 'largest-contentful-paint',
          buffered: true
        }
      )
      setTimeout(() => resolve(null), 100)
    } catch {
      resolve(null)
    }
  })
  return {
    ttfb: nav?.responseStart ?? 0,
    domContentLoaded: nav?.domContentLoadedEventEnd ?? 0,
    load: nav?.loadEventEnd ?? 0,
    lcp
  }
}

/** The page load's timings. Read them after `load` (`kitSettled` waits for it). */
export async function pageTimings(page: KitPage): Promise<PageTimings> {
  return page.evaluate(readTimings, undefined)
}

/** The most each timing may take, in ms. Every limit is optional. */
export type TimingBudget = { [K in keyof PageTimings]?: number }

/** Each timing over its budget, or [] when all hold. An LCP the browser never reported is not one. */
export function timingFindings(timings: PageTimings, budget: TimingBudget): string[] {
  const found: string[] = []
  for (const key of ['ttfb', 'domContentLoaded', 'load', 'lcp'] as const) {
    const limit = budget[key]
    const value = timings[key]
    if (limit !== undefined && value !== null && value > limit)
      found.push(`${key} took ${Math.round(value)} ms, over the ${limit} ms budget`)
  }
  return found
}

/** The timing budget's findings for the page as it loaded: [] when it holds. */
export async function timingBudget(page: KitPage, budget: TimingBudget): Promise<string[]> {
  return timingFindings(await pageTimings(page), budget)
}

export type { BundleBudget, BundleTotals } from './budget'
export { bundleFindings } from './budget'
