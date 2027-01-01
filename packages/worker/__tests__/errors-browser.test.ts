import type { ErrorReport } from '../src/errors/server'
import { afterEach, describe, expect, test } from 'bun:test'
import {
  ABANDONED_VIEW_TRANSITIONS,
  createBrowserObservability,
  ERROR_REPORT_PATH,
  firstLoadHeadScript,
  MAX_REPORTS_PER_PAGE
} from '../src/errors/browser'

/** A recording transport: every report that would leave the page. */
function recorder() {
  const sent: Array<{ endpoint: string; report: ErrorReport }> = []
  const transport = (endpoint: string, body: string) => {
    sent.push({ endpoint, report: JSON.parse(body) as ErrorReport })
  }
  return { sent, transport }
}

const ENDPOINT = `/build${ERROR_REPORT_PATH}`

describe('createBrowserObservability', () => {
  test('before init, captureException is a silent no-op', () => {
    const { sent, transport } = recorder()
    createBrowserObservability({ transport }).captureException(new Error('early'))
    expect(sent).toEqual([])
  })

  test('after init, a caught error is posted to the endpoint with its context', () => {
    const { sent, transport } = recorder()
    const obs = createBrowserObservability({ transport })
    obs.init({ endpoint: ENDPOINT, release: 'abc123', target: new EventTarget() })

    const boom = new Error('boom')
    obs.captureException(boom, { where: 'island' }, { tags: { surface: 'srd' } })

    expect(sent).toHaveLength(1)
    expect(sent[0]?.endpoint).toBe(ENDPOINT)
    expect(sent[0]?.report).toMatchObject({
      name: 'Error',
      message: 'boom',
      release: 'abc123',
      context: { where: 'island' },
      tags: { surface: 'srd' }
    })
    expect(sent[0]?.report.stack).toContain('boom')
  })

  test('an empty release is omitted rather than naming a release ""', () => {
    // Unset locally, Vite inlines `VITE_COMMIT_REF` as "" — not undefined.
    const { sent, transport } = recorder()
    const obs = createBrowserObservability({ transport })
    obs.init({ endpoint: ENDPOINT, release: '', target: new EventTarget() })
    obs.captureException(new Error('x'))
    expect(sent[0]?.report).not.toHaveProperty('release')
  })

  test('the fingerprint travels with the report, for the Worker to group by', () => {
    // A server defect carries a per-request id in its message, so
    // without a fingerprint one condition scatters across issues.
    const { sent, transport } = recorder()
    const obs = createBrowserObservability({ transport })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })
    obs.captureException(new Error('games.create failed [request 1b66]'), undefined, {
      fingerprint: ['server-defect', 'games.create']
    })
    expect(sent[0]?.report.fingerprint).toEqual(['server-defect', 'games.create'])
  })

  test('ignoreErrors drops a match of the error’s name and message, and only a match', () => {
    const { sent, transport } = recorder()
    const obs = createBrowserObservability({ transport, ignoreErrors: ['Transition was skipped'] })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })
    obs.captureException(Object.assign(new Error('Transition was skipped'), { name: 'AbortError' }))
    obs.captureException(new Error('a real one'))
    expect(sent.map(s => s.report.message)).toEqual(['a real one'])
  })

  test('ABANDONED_VIEW_TRANSITIONS drops every wording of an abandoned transition', () => {
    const { sent, transport } = recorder()
    const obs = createBrowserObservability({ transport, ignoreErrors: ABANDONED_VIEW_TRANSITIONS })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })
    for (const [name, message] of [
      ['AbortError', 'Transition was skipped'],
      ['AbortError', 'Skipping view transition because skipTransition() was called.'],
      ['InvalidStateError', 'Skipped view transition due to viewport resize'],
      ['InvalidStateError', 'Skipped ViewTransition due to document being hidden'],
      ['InvalidStateError', 'Transition was aborted because of invalid state']
    ] as const) {
      obs.captureException(Object.assign(new Error(message), { name }))
    }
    obs.captureException(new Error('a real one'))
    expect(sent.map(s => s.report.message)).toEqual(['a real one'])
  })

  test('the ResizeObserver loop notice is dropped with no ignoreErrors of the app’s own', () => {
    const { sent, transport } = recorder()
    const obs = createBrowserObservability({ transport })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })
    obs.captureException('ResizeObserver loop completed with undelivered notifications.')
    obs.captureException(new Error('ResizeObserver loop limit exceeded'))
    obs.captureException(new Error('a real one'))
    expect(sent.map(s => s.report.message)).toEqual(['a real one'])
  })

  test('a masked cross-origin Script error and iOS Chrome’s __gCrWeb are dropped', () => {
    const { sent, transport } = recorder()
    const obs = createBrowserObservability({ transport })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })
    obs.captureException('Script error.')
    obs.captureException(
      Object.assign(new Error("Can't find variable: __gCrWeb"), { name: 'ReferenceError' })
    )
    obs.captureException(new Error('Script error. in our own words'))
    expect(sent.map(s => s.report.message)).toEqual(['Script error. in our own words'])
  })

  test('Brave iOS’s injected window.ethereum line is dropped', () => {
    const { sent, transport } = recorder()
    const obs = createBrowserObservability({ transport })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })
    obs.captureException(
      Object.assign(
        new TypeError(
          "undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')"
        ),
        { stack: 'global code@https://site.example/build/:1:16' }
      )
    )
    obs.captureException(new Error('a real one'))
    expect(sent.map(s => s.report.message)).toEqual(['a real one'])
  })

  test('Brave iOS’s injected window.__firefox__ helpers are dropped', () => {
    const { sent, transport } = recorder()
    const obs = createBrowserObservability({ transport })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })
    const injected = (error: Error) =>
      Object.assign(error, { stack: 'global code@https://site.example/:1:12' })
    obs.captureException(
      injected(
        Object.assign(new Error("Can't find variable: __firefox__"), { name: 'ReferenceError' })
      )
    )
    obs.captureException(
      injected(new TypeError("undefined is not an object (evaluating 'window.__firefox__.reader')"))
    )
    obs.captureException(new Error('a real one'))
    expect(sent.map(s => s.report.message)).toEqual(['a real one'])
  })

  test('an error raised wholly inside a browser extension is dropped', () => {
    const { sent, transport } = recorder()
    const obs = createBrowserObservability({ transport })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })
    const fromExtension = (stack: string) =>
      Object.assign(new Error('Failed to connect to MetaMask'), { stack })
    obs.captureException(
      fromExtension(
        'Error: Failed to connect to MetaMask\n    at Object.connect (chrome-extension://nkbihfbeogaeaoehlefnkodbefgpgknn/scripts/inpage.js:7:84292)'
      )
    )
    obs.captureException(fromExtension('connect@moz-extension://1b2c/inpage.js:1:10'))
    obs.captureException(
      fromExtension(
        'Error: Failed to connect to MetaMask\n    at Object.connect (chrome-extension://abc/inpage.js:7:1)\n    at onClick (https://site.example/assets/index-abc.js:1:2)'
      )
    )
    obs.captureException(new Error('a real one'))
    // The third passes through a page script, so it is kept.
    expect(sent.map(s => s.report.message)).toEqual(['Failed to connect to MetaMask', 'a real one'])
  })

  test('the same error object is reported once, however many handlers see it', () => {
    const { sent, transport } = recorder()
    const obs = createBrowserObservability({ transport })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })
    const boom = new Error('seen twice')
    obs.captureException(boom)
    obs.captureException(boom)
    expect(sent).toHaveLength(1)
  })

  test('a page sends at most MAX_REPORTS_PER_PAGE reports', () => {
    const { sent, transport } = recorder()
    const obs = createBrowserObservability({ transport })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })
    for (let i = 0; i < MAX_REPORTS_PER_PAGE + 5; i++) obs.captureException(new Error(`loop ${i}`))
    expect(sent).toHaveLength(MAX_REPORTS_PER_PAGE)
  })

  test('a thrown non-Error, a cyclic context and a failing transport never throw', () => {
    const obs = createBrowserObservability({
      transport: () => {
        throw new Error('offline')
      }
    })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    expect(() => obs.captureException('a string', cyclic)).not.toThrow()
  })

  test('a non-Error is named NonError, with its JSON as the message', () => {
    const { sent, transport } = recorder()
    const obs = createBrowserObservability({ transport })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })
    obs.captureException({ code: 42 })
    expect(sent[0]?.report).toMatchObject({ name: 'NonError', message: '{"code":42}' })
  })

  test('init hears the window’s error and unhandledrejection events, once', () => {
    const { sent, transport } = recorder()
    const target = new EventTarget()
    const obs = createBrowserObservability({ transport })
    obs.init({ endpoint: ENDPOINT, target })
    obs.init({ endpoint: '/elsewhere', target })

    const uncaught = new Event('error')
    Object.assign(uncaught, { error: new Error('uncaught'), message: 'Uncaught Error: uncaught' })
    target.dispatchEvent(uncaught)
    const rejection = new Event('unhandledrejection')
    Object.assign(rejection, { reason: new Error('rejected') })
    target.dispatchEvent(rejection)

    expect(sent.map(s => [s.endpoint, s.report.message, s.report.tags])).toEqual([
      [ENDPOINT, 'uncaught', { handler: 'error' }],
      [ENDPOINT, 'rejected', { handler: 'unhandledrejection' }]
    ])
  })

  test('init reports a Trusted Types report-only violation, and no other', () => {
    const { sent, transport } = recorder()
    const target = new EventTarget()
    createBrowserObservability({ transport }).init({ endpoint: ENDPOINT, target })
    const violation = (disposition: string, effectiveDirective: string) => {
      const event = new Event('securitypolicyviolation')
      Object.assign(event, {
        disposition,
        effectiveDirective,
        documentURI: 'https://site.example/',
        sample: 'Element innerHTML|<p>',
        sourceFile: 'https://site.example/assets/kofi.js',
        lineNumber: 3
      })
      target.dispatchEvent(event)
    }
    violation('report', 'require-trusted-types-for')
    violation('enforce', 'script-src-elem')
    violation('report', 'script-src')

    expect(sent.map(s => [s.report.message, s.report.tags])).toEqual([
      [
        'require-trusted-types-for https://site.example/assets/kofi.js:3',
        { handler: 'securitypolicyviolation' }
      ]
    ])
  })

  test('a Trusted Types report from a script inline in the page is dropped', () => {
    const { sent, transport } = recorder()
    const target = new EventTarget()
    createBrowserObservability({ transport }).init({ endpoint: ENDPOINT, target })
    const violation = (sourceFile: string, sample: string) => {
      const event = new Event('securitypolicyviolation')
      Object.assign(event, {
        disposition: 'report',
        effectiveDirective: 'require-trusted-types-for',
        documentURI: 'https://site.example/items/brass-lantern/',
        sample,
        sourceFile,
        lineNumber: 1
      })
      target.dispatchEvent(event)
    }
    violation('https://site.example/items/brass-lantern/', 'Element innerHTML|Skip to content')
    violation('https://site.example/items/brass-lantern/?x=1', 'Element innerHTML|⌘K')
    violation('https://site.example/assets/TipJar.js', 'Element innerHTML|<style>')

    expect(sent.map(s => s.report.message)).toEqual([
      'require-trusted-types-for https://site.example/assets/TipJar.js:1'
    ])
  })

  test('a Trusted Types report from a script the site does not serve is dropped', () => {
    const { sent, transport } = recorder()
    const target = new EventTarget()
    createBrowserObservability({ transport }).init({ endpoint: ENDPOINT, target })
    const violation = (sourceFile: string, sample: string) => {
      const event = new Event('securitypolicyviolation')
      Object.assign(event, {
        disposition: 'report',
        effectiveDirective: 'require-trusted-types-for',
        documentURI: 'https://site.example/items/brass-lantern/',
        sample,
        sourceFile,
        lineNumber: 1
      })
      target.dispatchEvent(event)
    }
    violation('', 'Element innerHTML|<!DOCTYPE html><html lang="en"><head><me')
    violation('blob:1', 'eval|var KERNEL = 1')
    violation('blob:https://site.example/0b1c', 'eval|var KERNEL = 1')
    violation('chrome-extension://abc/content.js', 'Element innerHTML|<div>')
    violation('https://cdn.example.com/widget.js', 'Element innerHTML|<p>')
    violation('https://site.example/assets/TipJar.js', 'Element innerHTML|<style>')

    expect(sent.map(s => s.report.message)).toEqual([
      'require-trusted-types-for https://site.example/assets/TipJar.js:1'
    ])
  })

  test('teardown stops reporting and removes the window listeners', () => {
    const { sent, transport } = recorder()
    const target = new EventTarget()
    const obs = createBrowserObservability({ transport })
    const teardown = obs.init({ endpoint: ENDPOINT, target })
    teardown()

    obs.captureException(new Error('after teardown'))
    const rejection = new Event('unhandledrejection')
    Object.assign(rejection, { reason: new Error('after teardown too') })
    target.dispatchEvent(rejection)
    expect(sent).toEqual([])
  })

  test('a thrown value JSON cannot serialise is reported by its string form', () => {
    const { sent, transport } = recorder()
    const obs = createBrowserObservability({ transport })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })
    // A cycle, not a BigInt: the Discord SDK gives BigInt a toJSON once any file imports it.
    const cycle: { self?: unknown; toString: () => string } = { toString: () => 'a cycle' }
    cycle.self = cycle
    obs.captureException(cycle)
    expect(sent[0]?.report).toMatchObject({ name: 'NonError', message: 'a cycle' })
  })

  test('an oversized context is sent truncated, not dropped', () => {
    const { sent, transport } = recorder()
    const obs = createBrowserObservability({ transport })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })
    obs.captureException(new Error('big'), { blob: 'x'.repeat(5_000) })
    const context = sent[0]?.report.context as { truncated?: string }
    expect(context.truncated?.length).toBeLessThan(2_100)
  })

  test('each instance keeps its own state', () => {
    const { sent, transport } = recorder()
    const a = createBrowserObservability({ transport })
    const b = createBrowserObservability({ transport })
    a.init({ endpoint: ENDPOINT, target: new EventTarget() })
    b.captureException(new Error('b is not initialised'))
    expect(sent).toHaveLength(0)
  })
})

/**
 * The default transport: `navigator.sendBeacon`, and a `keepalive` fetch where
 * the beacon is missing or refuses the report.
 */
describe('the default transport', () => {
  const nav = globalThis.navigator as unknown as { sendBeacon?: unknown }
  const realBeacon = nav.sendBeacon
  const realFetch = globalThis.fetch

  afterEach(() => {
    nav.sendBeacon = realBeacon
    globalThis.fetch = realFetch
  })

  function capture(): void {
    const obs = createBrowserObservability()
    const teardown = obs.init({ endpoint: ENDPOINT, target: new EventTarget() })
    obs.captureException(new Error('sent'))
    teardown()
  }

  test('sends with sendBeacon when it accepts the report', () => {
    const beacons: unknown[][] = []
    nav.sendBeacon = (...args: unknown[]) => {
      beacons.push(args)
      return true
    }
    globalThis.fetch = (() => {
      throw new Error('fetch must not run')
    }) as unknown as typeof fetch
    capture()
    expect(beacons).toHaveLength(1)
    expect(beacons[0]?.[0]).toBe(ENDPOINT)
  })

  test('falls back to a keepalive POST, and swallows its failure', async () => {
    nav.sendBeacon = () => false
    const fetched: RequestInit[] = []
    globalThis.fetch = (async (_: unknown, init?: RequestInit) => {
      fetched.push(init ?? {})
      throw new Error('offline')
    }) as unknown as typeof fetch
    capture()
    await Promise.resolve()
    expect(fetched).toHaveLength(1)
    expect(fetched[0]).toMatchObject({ method: 'POST', keepalive: true })
  })
})

/** Minimal in-memory Storage stand-in. */
function fakeStorage(seed: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(seed))
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, v)
  } as Storage
}

/** A storage whose every access throws, as in a locked-down privacy mode. */
function hostileStorage(): Storage {
  const deny = () => {
    throw new Error('denied')
  }
  return {
    clear: deny,
    getItem: deny,
    key: deny,
    removeItem: deny,
    setItem: deny
  } as unknown as Storage
}

function firePreloadError(target: EventTarget): Event {
  const event = new Event('vite:preloadError', { cancelable: true })
  Object.defineProperty(event, 'payload', {
    value: new Error('Failed to fetch dynamically imported module: /assets/x-OLDHASH.js')
  })
  target.dispatchEvent(event)
  return event
}

/**
 * The deploy-skew reload guard, driven with a dispatched `vite:preloadError`
 * on a plain EventTarget. Storage, clock and reload are injected, so nothing
 * touches a real page.
 */
describe('installChunkRecovery', () => {
  function setup(
    deps: {
      storage?: Storage
      now?: () => number
      online?: () => boolean
      transport?: (endpoint: string, body: string) => void
    } = {}
  ) {
    const target = new EventTarget()
    const obs = createBrowserObservability({ transport: deps.transport })
    let reloads = 0
    const teardown = obs.installChunkRecovery({
      target,
      storage: deps.storage ?? fakeStorage(),
      reload: () => {
        reloads += 1
      },
      now: deps.now ?? (() => 1_000_000),
      online: deps.online
    })
    return { obs, target, teardown, reloads: () => reloads }
  }

  test('reloads once on the first preload failure, and cancels the rethrow', () => {
    const { target, teardown, reloads } = setup()
    const event = firePreloadError(target)
    teardown()

    expect(reloads()).toBe(1)
    expect(event.defaultPrevented).toBe(true)
  })

  test('once a recovery reload is on its way, the page reports nothing more', () => {
    // The router's boundary catching the failed route (`reading 'component'`)
    // is the same skew the reload is about to clear.
    const { sent, transport } = recorder()
    const { obs, target, teardown } = setup({ transport })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })

    firePreloadError(target)
    obs.captureException(new TypeError("Cannot read properties of undefined (reading 'component')"))
    teardown()

    expect(sent.map(s => s.report.fingerprint)).toEqual([['chunk-preload-error']])
  })

  test('a burst of failures in one page is one reload and one event', () => {
    // A page that fails several imports at once: the first schedules the
    // reload, and the rest are the same skew, not failed recoveries.
    const { sent, transport } = recorder()
    const { obs, target, teardown, reloads } = setup({ transport })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })

    firePreloadError(target)
    const second = firePreloadError(target)
    const third = firePreloadError(target)
    teardown()

    expect(reloads()).toBe(1)
    expect(second.defaultPrevented).toBe(true)
    expect(third.defaultPrevented).toBe(true)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.report).toMatchObject({
      fingerprint: ['chunk-preload-error'],
      tags: { recovered: 'true' }
    })
  })

  test('does NOT reload inside a cooldown a previous load recorded — the loop guard', () => {
    // The reload happened, the page came back, and it failed again at once.
    const { target, teardown, reloads } = setup({
      storage: fakeStorage({ 'chunk-reload-at': '1000000' }),
      now: () => 1_002_000
    })
    const event = firePreloadError(target)
    teardown()

    expect(reloads()).toBe(0)
    // Left to surface, not silently swallowed.
    expect(event.defaultPrevented).toBe(false)
  })

  test('rearms after the cooldown, so a later deploy in a long-lived tab still recovers', () => {
    const storage = fakeStorage({ 'chunk-reload-at': '1000000' })
    const { target, teardown, reloads } = setup({ storage, now: () => 1_060_000 })
    firePreloadError(target)
    teardown()

    expect(reloads()).toBe(1)
    expect(storage.getItem('chunk-reload-at')).toBe('1060000')
  })

  test('never reloads when sessionStorage throws, since nothing could stop a loop', () => {
    const { target, teardown, reloads } = setup({ storage: hostileStorage() })
    expect(() => firePreloadError(target)).not.toThrow()
    teardown()

    expect(reloads()).toBe(0)
  })

  test('a stored time in the future (the clock moved back) is no recent reload', () => {
    const storage = fakeStorage()
    storage.setItem('chunk-reload-at', String(9_000_000))
    const { target, teardown, reloads } = setup({ storage, now: () => 1_000_000 })
    firePreloadError(target)
    teardown()

    expect(reloads()).toBe(1)
  })

  test('listens on the global object (the page’s window) by default', () => {
    let reloads = 0
    const teardown = createBrowserObservability().installChunkRecovery({
      storage: fakeStorage(),
      reload: () => {
        reloads += 1
      }
    })
    firePreloadError(globalThis)
    teardown()

    expect(reloads).toBe(1)
  })

  test('offline, the page stays up and the one reload is kept for a real stale chunk', () => {
    const { sent, transport } = recorder()
    const storage = fakeStorage()
    let online = false
    const { obs, target, teardown, reloads } = setup({ storage, transport, online: () => online })
    obs.init({ endpoint: ENDPOINT, target: new EventTarget() })

    const offline = firePreloadError(target)
    expect(reloads()).toBe(0)
    // Vite rethrows, so the import rejects and the app can say so.
    expect(offline.defaultPrevented).toBe(false)
    expect(storage.getItem('chunk-reload-at')).toBeNull()
    expect(sent).toHaveLength(0)

    online = true
    firePreloadError(target)
    teardown()
    expect(reloads()).toBe(1)
  })

  test('removes its listener on teardown', () => {
    const { target, teardown, reloads } = setup()
    teardown()
    firePreloadError(target)

    expect(reloads()).toBe(0)
  })
})

describe('firstLoadHeadScript', () => {
  /** Runs the script as a page's head would; each `load()` is one page load in the same tab. */
  function tab({ online = true, storage = fakeStorage() as Storage | null } = {}) {
    let now = 1_000_000
    let reloads = 0
    const load = () => {
      const heard = new Map<string, (event: unknown) => void>()
      new Function(
        'addEventListener',
        'removeEventListener',
        'location',
        'navigator',
        'sessionStorage',
        'Date',
        'setTimeout',
        firstLoadHeadScript()
      )(
        (type: string, listener: (event: unknown) => void) => heard.set(type, listener),
        (type: string) => heard.delete(type),
        { origin: 'https://lantern.town', reload: () => (reloads += 1) },
        { onLine: online },
        storage,
        { now: () => now },
        (run: () => void) => run()
      )
      return {
        fail: (target: object) => heard.get('error')?.({ target }),
        done: () => heard.get('load')?.({})
      }
    }
    return { load, reloads: () => reloads, wait: (ms: number) => (now += ms) }
  }
  const sheet = { tagName: 'LINK', rel: 'stylesheet', href: 'https://lantern.town/assets/a.css' }
  const script = { tagName: 'SCRIPT', src: 'https://lantern.town/assets/a.js' }

  test('a missing stylesheet or script reloads the page, three times at most', () => {
    const page = tab()
    const first = page.load()
    first.fail(sheet)
    // Both files of one page are one reload.
    first.fail(script)
    expect(page.reloads()).toBe(1)
    // However slowly each one fails.
    for (let i = 0; i < 4; i++) {
      page.wait(120_000)
      page.load().fail(script)
    }
    expect(page.reloads()).toBe(3)
    page.wait(300_000)
    page.load().fail(sheet)
    expect(page.reloads()).toBe(4)
  })

  test('leaves pictures, other sites, a loaded page, and a page it cannot count for alone', () => {
    const page = tab()
    const load = page.load()
    load.fail({ tagName: 'IMG', src: 'https://lantern.town/a.png' })
    load.fail({ tagName: 'SCRIPT', src: 'https://lantern.town.evil/a.js' })
    load.fail({ tagName: 'LINK', rel: 'preload', href: sheet.href })
    load.done()
    load.fail(sheet)
    const offline = tab({ online: false })
    offline.load().fail(sheet)
    const denied = tab({ storage: null })
    denied.load().fail(sheet)
    expect([page, offline, denied].map(t => t.reloads())).toEqual([0, 0, 0])
  })
})
