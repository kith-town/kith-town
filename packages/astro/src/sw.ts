/**
 * A site's service worker, as one function that {@link serviceWorkerSource}
 * writes into `/sw.js` (Duality.town's, made general). Pages from the network
 * first; offline, the page as last seen, then the site's offline page. Hashed
 * files (`/_astro/`) from the cache first; data files from the cache, refreshed
 * behind it. What a request gets is the site's own `strategyFor`.
 *
 * It is stringified, so it must stay self-contained: no imports, and nothing
 * from this module's scope but types. Everything it touches comes in as an
 * argument, which is also how the tests run it against a fake scope.
 *
 * Why a deploy is never hidden by it:
 * - Pages are fetched from the network first; a cached page is only ever the
 *   answer when the network fails or stalls. So the worker can't hold anyone on old HTML.
 * - The shell (`config.shell`) is fetched again by every build's worker, into
 *   a cache named for that build; earlier builds' shells are deleted on activate.
 * - Pages opened, hashed files and data are kept across builds in caches of
 *   their own, so a page seen last week still opens offline after a deploy,
 *   with the hashed files it names. They are bounded by count, oldest out first.
 * - A site can list a build's every hashed file (`config.precache`, from {@link precacheFiles}),
 *   so an app opens offline in parts no page names, and hold a new build's worker while one of
 *   its apps is open (`config.holdWhile`), until that tab asks it to take over.
 */

/**
 * What the worker does with a request:
 * - `bypass`: nothing; the browser makes it as if there were no worker.
 * - `page`: an HTML navigation. The network first; offline, the copy last seen, then the offline page.
 * - `immutable`: a file whose name carries its hash (`/_astro/`). The cache first.
 * - `refresh`: the cached copy at once, replaced from the network in the background.
 */
export type Strategy = 'bypass' | 'page' | 'immutable' | 'refresh'

/** A request as `strategyFor` sees it. */
export interface RoutedRequest {
  url: string
  method: string
  /** `Request.mode`: `navigate` for a page load. */
  mode?: string | undefined
}

/**
 * A site's routing: a self-contained function (no imports, nothing from its
 * module's scope), since it is written into the worker as source.
 */
export type StrategyFor = (request: RoutedRequest, origin: string) => Strategy

export interface WorkerConfig {
  /**
   * The prefix of every cache the worker keeps (`dt`): letters and digits.
   * Only this prefix's own kinds of cache are ever deleted.
   */
  prefix: string
  /** The build this worker belongs to; names the shell cache. */
  version: string
  /** Paths fetched on install. Every one must answer, or the install fails and is retried. */
  shell: string[]
  /** The page shown for a navigation that has neither network nor cache. In `shell`. */
  offline: string
  /**
   * Apps that are one page each (`/build/`): offline, any address under one
   * is answered by that page, if kept. In `shell`, to open offline from the first visit.
   */
  apps: string[]
  /**
   * One page (in `shell`) that boots every app in `apps` as a single-page app (`/build/`). Then an
   * app's addresses are fetched from the network with no time limit, and offline get this build's
   * copy of that page, never a copy kept from a visit: one kept from an earlier build can name
   * hashed files this build no longer holds. Default: each app's own page, kept from visits.
   */
  appShell?: string | undefined
  /** Most pages, hashed files and data files kept from visits. */
  maxPages: number
  maxAssets: number
  maxData: number
  /** How long (ms) a page seen before waits for the network before its saved copy is shown. */
  pageTimeout: number
  /** How long (ms) one request may take while the worker installs. */
  installTimeout: number
  /**
   * Where the build puts its hashed files, as a path (`/_astro/`, Astro's default; `/assets/` for
   * `build.assets: 'assets'`). Install follows the references a page, script or stylesheet makes
   * to files there. Default `/_astro/`.
   */
  assets?: string | undefined
  /**
   * Files fetched on install into the hashed-file cache, every one of them, or the install fails
   * and is retried: a build's whole list of chunks, so an app opens offline in any part of it,
   * not only the parts its pages name. {@link precacheFiles} reads the list from the built site.
   * Kept in a cache of this build's own, never trimmed and not counted against `maxAssets`, and
   * deleted whole once a newer build takes over (files unchanged are copied, not fetched again).
   */
  precache?: string[] | undefined
  /**
   * Apps a tab may stay open in for a long session (`/build/`). If a window is open under one when
   * a new build's worker installs, it waits instead of taking over, until a page asks it to with
   * `postMessage({ type: 'skip-waiting' })` or every tab closes. So every page should post that at
   * its next page change once a worker is waiting (`registration.waiting`), not only the app's.
   * With none open at install it takes over at once.
   */
  holdWhile?: string[] | undefined
}

interface CacheLike {
  match(key: string): Promise<Response | undefined>
  put(key: string, response: Response): Promise<void>
  delete(key: string): Promise<boolean>
  keys(): Promise<readonly { url: string }[]>
}

interface LifecycleEvent {
  waitUntil(work: Promise<unknown>): void
}

interface FetchLike extends LifecycleEvent {
  request: Request
  respondWith(response: Promise<Response>): void
}

interface MessageLike extends LifecycleEvent {
  data: unknown
  /** The page that sent it. */
  source?: { id: string } | null | undefined
}

/** The parts of `ServiceWorkerGlobalScope` the worker uses. */
export interface WorkerScope {
  location: { origin: string }
  caches: {
    open(name: string): Promise<CacheLike>
    keys(): Promise<string[]>
    delete(name: string): Promise<boolean>
    match(key: string): Promise<Response | undefined>
  }
  fetch(input: string | Request, init?: RequestInit): Promise<Response>
  clients: {
    claim(): Promise<void>
    matchAll(options: {
      type: 'window'
      includeUncontrolled: boolean
    }): Promise<readonly { url: string; id: string }[]>
  }
  skipWaiting(): Promise<void>
  addEventListener(type: 'install' | 'activate', listener: (event: LifecycleEvent) => void): void
  addEventListener(type: 'fetch', listener: (event: FetchLike) => void): void
  addEventListener(type: 'message', listener: (event: MessageLike) => void): void
}

/** The worker: wires `sw`'s events. Written into `/sw.js` by {@link serviceWorkerSource}. */
export function serviceWorker(
  sw: WorkerScope,
  config: WorkerConfig,
  strategyFor: StrategyFor
): void {
  const origin = sw.location.origin
  const SHELL = `${config.prefix}-shell-${config.version}`
  const PAGES = `${config.prefix}-pages-v1`
  const ASSETS = `${config.prefix}-assets-v1`
  const DATA = `${config.prefix}-data-v1`
  /** When each build's worker began installing, so activate never deletes a newer build's caches. */
  const BUILDS = `${config.prefix}-builds`
  const buildKey = (version: string) => `${origin}/__builds/${encodeURIComponent(version)}`
  /** This build's `config.precache`: a cache of its own, so no other build's worker trims it. */
  const PRECACHE = `${config.prefix}-precache-${config.version}`
  const inShell = new Set(config.shell)

  /** Whether `path` is `root` or under it. */
  const under = (path: string, root: string) =>
    path === root || path.startsWith(root.endsWith('/') ? root : `${root}/`)

  /** The cache a response belongs in, and the most it may hold (0: no limit). */
  const home = (strategy: Strategy, path: string): [name: string, max: number] => {
    if (inShell.has(path)) return [SHELL, 0]
    if (strategy === 'page') return [PAGES, config.maxPages]
    if (strategy === 'immutable') return [ASSETS, config.maxAssets]
    return [DATA, config.maxData]
  }

  /**
   * A page is kept under its path alone: the HTML is static, so `?utm=…` is the same page.
   * Data keeps its query. Both are absolute, as the Cache API requires.
   */
  const keyOf = (strategy: Strategy, url: URL) =>
    strategy === 'page' ? url.origin + url.pathname : url.origin + url.pathname + url.search

  /** Only a whole, same-origin, successful answer is kept; never one the server marks private. */
  const storable = (response: Response, strategy: Strategy) =>
    response.ok &&
    response.type === 'basic' &&
    !response.redirected &&
    !/no-store|private/i.test(response.headers.get('Cache-Control') ?? '') &&
    (strategy !== 'page' || /text\/html/i.test(response.headers.get('Content-Type') ?? ''))

  /** A hashed file kept in any cache on the origin, if that copy is one that may be kept. */
  const anyCopy = async (key: string) => {
    const copy = await sw.caches.match(key)
    return copy && storable(copy, 'immutable') ? copy : undefined
  }

  const trim = async (name: string, max: number) => {
    if (!max) return
    const cache = await sw.caches.open(name)
    const keys = await cache.keys()
    // Keys come back oldest first.
    for (const key of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(key.url)
  }

  /**
   * A hashed file is read from this build's precache first. One a page loads from it is copied to
   * the hashed files kept across builds (handed to `later`), so a page seen now still opens
   * offline after the next deploy deletes this precache.
   */
  const read = async (
    strategy: Strategy,
    url: URL,
    later: (work: Promise<unknown>) => void = () => undefined
  ) => {
    const [name] = home(strategy, url.pathname)
    const key = keyOf(strategy, url)
    const cache = await sw.caches.open(name)
    if (strategy === 'immutable') {
      // This build's precache, then any build's: a tab that loaded a newer build while this
      // worker still runs (held, or before the first build with a precache) finds that build's
      // chunks too. Hashed names make any copy the right one.
      const kept =
        (config.precache?.length ? await (await sw.caches.open(PRECACHE)).match(key) : undefined) ??
        (await anyCopy(key))
      if (kept) {
        const copy = kept.clone() as Response
        later(
          (async () => {
            // Not trimmed here: one app session's chunks never push out each other.
            if (!(await cache.match(key))) await cache.put(key, copy)
          })().catch(() => undefined)
        )
        return kept
      }
    }
    return cache.match(key)
  }

  const write = async (strategy: Strategy, url: URL, response: Response) => {
    const [name, max] = home(strategy, url.pathname)
    await (await sw.caches.open(name)).put(keyOf(strategy, url), response)
    await trim(name, max)
  }

  /**
   * Fetch and keep, when the answer may be kept. The caller gets the response at once and whatever
   * the cache does: the write is handed to `later`, and a write that fails (storage full) only
   * means nothing was kept.
   */
  const fetchAndKeep = async (
    strategy: Strategy,
    url: URL,
    request: string | Request,
    later: (work: Promise<unknown>) => void,
    init?: RequestInit
  ) => {
    const response = await sw.fetch(request, init)
    if (storable(response, strategy))
      later(write(strategy, url, response.clone() as Response).catch(() => undefined))
    return response
  }

  /**
   * The hashed files a page, script or stylesheet names. Fonts are in every stylesheet for every
   * script; only the Latin WOFF2 files are taken, the ones an English page loads.
   */
  const ASSET_DIR = config.assets ?? '/_astro/'
  const assetRef = new RegExp(
    `["'(=](${ASSET_DIR.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}[\\w.@~/-]+\\.[a-z0-9]+|\\.\\.?/[\\w.@~/-]+\\.[a-z0-9]+)`,
    'g'
  )
  const referenced = (text: string, base: URL) => {
    const found: URL[] = []
    const relative = base.pathname.startsWith(ASSET_DIR)
    for (const match of text.matchAll(assetRef)) {
      const ref = match[1] ?? ''
      // A relative reference is read only from a hashed file, and must land back in the folder.
      if (ref.startsWith('.') && !relative) continue
      const url = new URL(ref, base)
      if (!url.pathname.startsWith(ASSET_DIR)) continue
      if (
        /\.(woff2?|ttf|otf|eot)$/.test(url.pathname) &&
        !/-latin-\d[^/]*\.woff2$/.test(url.pathname)
      )
        continue
      found.push(url)
    }
    return found
  }

  /** Whether `url` is in a `holdWhile` app. */
  const inHeldApp = (url: string) => {
    const path = new URL(url).pathname
    return (config.holdWhile ?? []).some(root => under(path, root))
  }

  /**
   * Whether a window is open in a `holdWhile` app. A worker can't tell which build a tab runs, so
   * a tab opened after the deploy holds it too, until it unloads; meanwhile the active worker
   * serves that tab the new build's chunks from the new build's precache.
   */
  const heldOpen = async () =>
    (config.holdWhile ?? []).length > 0 &&
    (await sw.clients.matchAll({ type: 'window', includeUncontrolled: true })).some(client =>
      inHeldApp(client.url)
    )

  /**
   * Install: fetch the shell, then `config.precache` into this build's own cache, then every
   * hashed file the shell's pages need, followed through the scripts' own imports. The list is
   * read from the built pages instead of being written into the worker, so it cannot disagree
   * with them. A shell path or a precache file that fails fails the install; any other hashed
   * file that fails is only missed. Every request has a time limit, so one that stalls cannot
   * hold the install open. Then take over, unless a `holdWhile` app is open.
   */
  const install = async () => {
    // Noted before this build makes a cache, so an older build's worker activating meanwhile
    // knows this build's caches are newer and leaves them alone. A count, not the clock, which
    // can be wrong or set back. A build installing again keeps its place.
    const builds = await sw.caches.open(BUILDS)
    if (!(await builds.match(buildKey(config.version)))) {
      let last = 0
      for (const key of await builds.keys())
        last = Math.max(last, Number((await (await builds.match(key.url))?.text()) ?? 0) || 0)
      await builds.put(buildKey(config.version), new Response(`${last + 1}`))
    }
    const shell = await sw.caches.open(SHELL)
    const queue: URL[] = []
    await Promise.all(
      config.shell.map(async path => {
        const url = new URL(path, origin)
        // `no-cache`: ask the server, so a new build's shell is never filled from the HTTP cache.
        const response = await sw.fetch(url.href, {
          cache: 'no-cache',
          signal: AbortSignal.timeout(config.installTimeout)
        })
        if (!response.ok || response.type !== 'basic' || response.redirected)
          throw new Error(`precache ${path}: ${response.status}`)
        if (/text\/html/i.test(response.headers.get('Content-Type') ?? ''))
          queue.push(...referenced(await response.clone().text(), url))
        await shell.put(url.href, response)
      })
    )

    const assets = await sw.caches.open(ASSETS)
    const seen = new Set<string>()
    // The site's own list, into this build's own cache: every file, or no install. A few at a
    // time, so each request's time limit runs while it is sent, not while it waits behind
    // hundreds of others.
    /**
     * The time limit covers waiting for an answer, not the download: a large chunk on a slow
     * connection is let finish, or that device could never install a new build.
     */
    const answered = async (href: string) => {
      const abort = new AbortController()
      const timer = setTimeout(() => abort.abort(), config.installTimeout)
      try {
        return await sw.fetch(href, { signal: abort.signal })
      } finally {
        clearTimeout(timer)
      }
    }
    const list = [...(config.precache ?? [])]
    const listed = new Set(list.map(path => new URL(path, origin).href))
    const precache = list.length ? await sw.caches.open(PRECACHE) : undefined
    const precacheOne = async (path: string) => {
      const url = new URL(path, origin)
      // Held anywhere (an earlier build's precache, or the hashed files): copied, not fetched.
      const response = (await anyCopy(url.href)) ?? (await answered(url.href))
      if (!storable(response, 'immutable')) throw new Error(`precache ${path}: ${response.status}`)
      // What it names that isn't listed itself (a stylesheet's image) joins the hashed files.
      if (/\.(js|css)$/.test(url.pathname))
        queue.push(
          ...referenced(await response.clone().text(), url).filter(ref => !listed.has(ref.href))
        )
      await precache?.put(url.href, response)
    }
    // One failure fails the install: the other runners stop taking files, every runner is let
    // finish its file, and nothing half-filled is left behind for the next install.
    const runs = await Promise.allSettled(
      Array.from({ length: Math.min(6, list.length) }, async () => {
        for (let path = list.shift(); path !== undefined; path = list.shift())
          await precacheOne(path).catch(error => {
            list.length = 0
            throw error
          })
      })
    )
    const failed = runs.find(run => run.status === 'rejected')
    if (failed) {
      await sw.caches.delete(PRECACHE)
      throw failed.reason
    }
    for (let url = queue.shift(); url; url = queue.shift()) {
      if (seen.has(url.href)) continue
      seen.add(url.href)
      try {
        // A file already held (with the hashed files, or just precached) is put again, not
        // fetched: that makes it the newest, so the count limit drops files of old builds before
        // files this build's pages use.
        const response =
          (await anyCopy(url.href)) ??
          (await sw.fetch(url.href, { signal: AbortSignal.timeout(config.installTimeout) }))
        if (!storable(response, 'immutable')) continue
        if (/\.(js|css)$/.test(url.pathname))
          queue.push(...referenced(await response.clone().text(), url))
        await assets.put(url.href, response)
      } catch {
        // Missed now; cached when a page asks for it.
      }
    }
    // Wait while a long session is open in a held app: it moves onto the new build when it asks.
    const hold = await heldOpen()
    // An older build's (held) worker that activated meanwhile deletes every shell and precache
    // but its own: then this install fails and is retried, rather than taking over with nothing
    // kept. Checked last; once installed this worker is the one waiting, so no older one
    // activates after it.
    const left = await sw.caches.keys()
    if (!left.includes(SHELL) || (precache && !left.includes(PRECACHE)))
      throw new Error('install: its caches were deleted while installing')
    if (hold) return
    // Otherwise take over at once. Pages come from the network, and hashed files a page loaded
    // are kept across builds, so an open tab on the old build keeps working under the new worker.
    // The exception is a chunk that only the old build's `config.precache` held and the tab never
    // loaded: it goes with that precache on activate, as with Workbox. Only a long session in an
    // app is likely to want one, which is what `holdWhile` is for; anywhere else a page change is
    // a full load of the new build.
    await sw.skipWaiting()
  }

  const activate = async () => {
    const keep = [SHELL, PAGES, ASSETS, DATA, PRECACHE]
    const builds = await sw.caches.open(BUILDS)
    const began = async (version: string) =>
      Number((await (await builds.match(buildKey(version)))?.text()) ?? 0)
    const mine = await began(config.version)
    // Only this worker's own kinds of cache: an earlier build's shell or precache, or a retired
    // version; never a build that began installing after this one (it may be filling them now).
    // An earlier build's precache goes whole, as Workbox's does: a tab still on that build is a
    // long session only in a `holdWhile` app, which moves on at its next page change.
    for (const name of await sw.caches.keys()) {
      const kind = name.startsWith(`${config.prefix}-`) ? name.slice(config.prefix.length + 1) : ''
      const build = /^(?:shell|precache)-(.+)$/.exec(kind)?.[1]
      if (!/^(shell-.+|precache-.+|(pages|assets|data)-v\d+)$/.test(kind) || keep.includes(name))
        continue
      if (build !== undefined && (await began(build)) > mine) continue
      await sw.caches.delete(name)
      if (build !== undefined) await builds.delete(buildKey(build))
    }
    await trim(ASSETS, config.maxAssets)
    // Control the page that registered the worker, so what it opens next is kept.
    await sw.clients.claim()
  }

  /**
   * The network first. Offline: the page as last seen, then its app's page, then the offline
   * page. A connection that stalls counts as offline for a page with a saved copy or an app's
   * page: after `config.pageTimeout` that is shown, and the network's answer, if it comes, is
   * kept for next time. A page is kept under its path alone, so a page route's HTML must not
   * depend on its query.
   */
  const page = async (event: FetchLike, url: URL) => {
    const later = (work: Promise<unknown>) => event.waitUntil(work)
    const slashed = new URL(url.href)
    if (!slashed.pathname.endsWith('/')) slashed.pathname += '/'
    const saved = async () => (await read('page', url)) ?? (await read('page', slashed))

    // An address inside an app (`/build/c/<id>/`) is that app's one page: offline, its shell.
    const app = config.apps.find(root => under(url.pathname, root))
    // One shell boots every app: the network, else this build's shell, never a kept copy.
    if (app && config.appShell) {
      try {
        return await sw.fetch(event.request)
      } catch (error) {
        const shell = await read('page', new URL(config.appShell, origin))
        if (shell) return shell
        throw error
      }
    }
    const appShell = async () => (app ? read('page', new URL(app, origin)) : undefined)

    const network = fetchAndKeep('page', url, event.request, later)
    let timer: ReturnType<typeof setTimeout> | undefined
    const stalled = new Promise<void>(resolve => {
      timer = setTimeout(resolve, config.pageTimeout)
    }).then(async () => (await saved()) ?? (await appShell()) ?? network)
    try {
      const response = await Promise.race([network, stalled])
      // Shown from the saved copy: let the request finish, so the page is fresh next time.
      event.waitUntil(network.catch(() => undefined))
      return response
    } catch (error) {
      const cached =
        (await saved()) ??
        (await appShell()) ??
        (await read('page', new URL(config.offline, origin)))
      if (cached) return cached
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  const cacheFirst = async (event: FetchLike, url: URL) =>
    (await read('immutable', url, work => event.waitUntil(work))) ??
    fetchAndKeep('immutable', url, event.request, work => event.waitUntil(work))

  /** The cached copy now, and a fresh one for next time, asked of the server, not the HTTP cache. */
  const refresh = async (event: FetchLike, url: URL) => {
    const cached = await read('refresh', url)
    const fresh = fetchAndKeep('refresh', url, event.request, work => event.waitUntil(work), {
      cache: 'no-cache'
    })
    if (!cached) return fresh
    event.waitUntil(fresh.catch(() => undefined))
    return cached
  }

  /**
   * The page that registered the worker was loaded before the worker controlled it, so nothing
   * of it was kept. It sends its own address and the files it loaded; they are fetched (from the
   * HTTP cache, mostly) and kept as if the worker had seen them.
   */
  const warm = async (pageUrl: unknown, urls: unknown[]) => {
    const writes: Promise<unknown>[] = []
    const wanted: [Strategy, URL][] = []
    const add = (raw: unknown, mode: string) => {
      if (typeof raw !== 'string') return
      try {
        // A page may send its addresses relative: they are read on this origin.
        const url = new URL(raw, origin)
        const strategy = strategyFor({ url: url.href, method: 'GET', mode }, origin)
        if (strategy === 'bypass' || (strategy === 'page') !== (mode === 'navigate')) return
        // An app page answered by `appShell` is never read from a kept copy: none is kept.
        if (
          strategy === 'page' &&
          config.appShell &&
          config.apps.some(root => under(url.pathname, root))
        )
          return
        wanted.push([strategy, url])
      } catch {
        // Not an address: skipped.
      }
    }
    add(pageUrl, 'navigate')
    for (const raw of urls.slice(0, 80)) add(raw, 'no-cors')
    for (const [strategy, url] of wanted) {
      try {
        url.hash = ''
        if (!(await read(strategy, url, work => writes.push(work))))
          await fetchAndKeep(strategy, url, url.href, work => writes.push(work))
      } catch {
        // Offline already, or the file is gone: nothing to keep.
      }
    }
    await Promise.all(writes)
  }

  sw.addEventListener('install', event => event.waitUntil(install()))
  sw.addEventListener('activate', event => event.waitUntil(activate()))
  sw.addEventListener('fetch', event => {
    const { request } = event
    const strategy = strategyFor(
      { url: request.url, method: request.method, mode: request.mode },
      origin
    )
    // Not answering leaves the request to the browser, untouched: sign-in, the account's API,
    // writes, other origins. A ranged request is left alone too; a cache holds whole files.
    if (strategy === 'bypass' || request.headers.has('Range')) return
    const url = new URL(request.url)
    event.respondWith(
      strategy === 'page'
        ? page(event, url)
        : strategy === 'immutable'
          ? cacheFirst(event, url)
          : refresh(event, url)
    )
  })
  sw.addEventListener('message', event => {
    const data = event.data as { type?: unknown; page?: unknown; urls?: unknown } | null
    if (data?.type === 'warm' && Array.isArray(data.urls))
      event.waitUntil(warm(data.page, data.urls))
    // A held worker's go-ahead, from a page moving onto the new build. An app tab's is taken at
    // once: it is the session the hold was for (a second app tab open at the same time recovers
    // as any page whose chunks a deploy removed). Any other page's, once no app tab is open.
    if (data?.type === 'skip-waiting')
      event.waitUntil(
        (async () => {
          const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true })
          const sender = windows.find(client => client.id === event.source?.id)
          if (sender && inHeldApp(sender.url)) return sw.skipWaiting()
          if (!(await heldOpen())) return sw.skipWaiting()
        })()
      )
  })
}

/** Text for a `//` comment: one line, whatever it was given. */
const oneLine = (text: string): string => text.replace(/[\r\n\u2028\u2029]+/g, ' ')

/** What a site gives {@link serviceWorkerSource}. */
export interface ServiceWorkerSourceOptions {
  /** The site's name, for the file's first line. */
  site: string
  config: WorkerConfig
  strategyFor: StrategyFor
}

/**
 * The text of `/sw.js`: the worker and the site's routing as source, called
 * with this build's settings. Written so the worker is type-checked and tested
 * as TypeScript with no second bundle: `Function.prototype.toString` gives
 * each one's compiled JavaScript. Serve it from a pre-rendered route, with a
 * new `config.version` each build, so the browser installs it.
 */
export function serviceWorkerSource(options: ServiceWorkerSourceOptions): string {
  const routing = options.strategyFor.toString()
  // A method shorthand (`strategyFor(r, o) {…}`) or a bound function isn't a
  // function expression: refused here, not as a worker that never installs.
  try {
    if (routing.includes('[native code]')) throw new Error('native')
    new Function(`return (${routing})`)
  } catch {
    throw new Error(
      'serviceWorkerSource: strategyFor must be a plain, self-contained function (a function declaration or an arrow)'
    )
  }
  if (!/^[a-z0-9]+$/i.test(options.config.prefix))
    throw new Error('serviceWorkerSource: config.prefix must be letters and digits')
  const { appShell, shell } = options.config
  if (appShell !== undefined && !shell.includes(appShell))
    throw new Error('serviceWorkerSource: config.appShell must be one of config.shell')
  if (options.config.assets !== undefined && !ASSETS_PATH.test(options.config.assets))
    throw new Error("serviceWorkerSource: config.assets must be a folder path, like '/assets/'")
  return [
    `// ${oneLine(options.site)} service worker, build ${oneLine(options.config.version)}. Source: @kithtown/astro/sw.`,
    `(${serviceWorker.toString()})(`,
    `  self,`,
    `  ${JSON.stringify(options.config)},`,
    `  ${routing},`,
    `)`,
    ''
  ].join('\n')
}

/** A hashed-files folder as a site path: `/assets/`, `/app/_astro/`; never `/` alone. */
const ASSETS_PATH = /^(\/[\w.@~-]+)+\/$/

/** What {@link precacheFiles} takes. */
export interface PrecacheFilesOptions {
  /**
   * Files to list, by their path from `dir` (`_astro/app.1a2b.js`). Default: the hashed scripts
   * and styles in `_astro/`, and its Latin WOFF2 fonts (the ones an English page loads). Only list files whose name carries their hash: they are
   * served from the cache first, so a file whose content changes under one name would go stale.
   */
  include?: RegExp | undefined
  /** Files to leave out, by the same path. */
  exclude?: RegExp | undefined
  /**
   * The hashed-file folder the default `include` reads, as `config.assets` names it. Default
   * `/_astro/`. The paths listed are `dir`'s own, so a site with an Astro `base` lists with
   * `include` and adds its base.
   */
  assets?: string | undefined
}

/**
 * The files under `dir` (a built site, `dist/` or `dist/client/`) for `config.precache`, as
 * site paths (`/_astro/app.1a2b.js`), sorted. Build-time only (it reads the disk): call it once
 * the client files are written, from an `astro:build:done` hook that writes `/sw.js` with
 * {@link serviceWorkerSource}.
 */
export async function precacheFiles(
  dir: string,
  options: PrecacheFilesOptions = {}
): Promise<string[]> {
  const { readdir } = await import('node:fs/promises')
  const { join, relative, sep } = await import('node:path')
  const assets = options.assets ?? '/_astro/'
  if (!ASSETS_PATH.test(assets))
    throw new Error("precacheFiles: assets must be a folder path, like '/assets/'")
  const folder = assets.slice(1, -1)
  const include =
    options.include ??
    new RegExp(
      `^${folder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/(.+\\.(js|css)|[^/]*-latin-\\d[^/]*\\.woff2)$`
    )
  const found: string[] = []
  let matched = 0
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    // `parentPath` from Node 20.12; `path` before it.
    const parent = entry.parentPath ?? (entry as { path?: string }).path ?? dir
    const path = relative(dir, join(parent, entry.name)).split(sep).join('/')
    if (!include.test(path)) continue
    matched += 1
    if (!options.exclude?.test(path)) found.push(`/${path}`)
  }
  // A named folder that isn't there is a wrong `assets`, not an empty build: say so. The
  // default may be absent (a build with no scripts and inlined CSS writes no `_astro/`).
  if (options.assets !== undefined && !options.include && !matched) {
    const { stat } = await import('node:fs/promises')
    const there = await stat(join(dir, folder)).then(
      info => info.isDirectory(),
      () => false
    )
    if (!there) throw new Error(`precacheFiles: no ${assets} folder under ${dir}`)
  }
  return found.sort()
}
