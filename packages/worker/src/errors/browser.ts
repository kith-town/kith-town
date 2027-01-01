/**
 * Browser error reporting for a site's pages and apps.
 *
 * Cloudflare has no browser error tracking, so each app posts its errors to its
 * own Worker, at `ERROR_REPORT_PATH` under the app's base. The Worker
 * (`handleErrorReport` from `@kithtown/worker/errors`) logs each one as an
 * `Error`, and Workers Issues groups it with the Worker's own.
 *
 * What this reports:
 *
 * - **Uncaught errors and unhandled rejections**, through the window's own
 *   `error` and `unhandledrejection` events, once `init` has run.
 * - **Caught errors**, through {@link BrowserObservability.captureException}.
 *   Catching is exactly what keeps an error away from those window events, so
 *   every deliberately-caught error is reported through it.
 * - **Chunk failures**, through `installChunkRecovery`.
 *
 * It never throws and never retries: a report that cannot be sent is dropped.
 * At most {@link MAX_REPORTS_PER_PAGE} leave one page, so a render loop cannot
 * flood the endpoint, and an error object is reported once however many
 * handlers see it.
 */

import type { ErrorReport } from './server'
import { bareUrls, ERROR_REPORT_PATH } from './server'

export { ERROR_REPORT_PATH }

/**
 * Grouping and labelling for a captured event.
 *
 * `fingerprint` groups events whose message varies per event (a request id,
 * an entity id): grouped by message, one condition becomes one issue per event.
 */
export interface CaptureOptions {
  /**
   * Stable name for the condition. The Worker logs the error under it instead
   * of the message, so pass the things that identify the *condition* and
   * nothing that varies per event (never a request id, an entity id, or a
   * bundle hash).
   */
  fingerprint?: string[] | undefined
  /** Short labels, logged with the event. */
  tags?: Record<string, string> | undefined
}

/** Per-app settings that do not come from the environment. */
export interface BrowserObservabilityConfig {
  /**
   * Substrings of `${name}: ${message}` to drop before sending. Browser noise
   * that is not the app's to fix.
   */
  ignoreErrors?: readonly string[] | undefined
  /**
   * How a report leaves the page. Defaults to `navigator.sendBeacon`, falling
   * back to a `keepalive` fetch; tests inject one.
   */
  transport?: ((endpoint: string, body: string) => void) | undefined
}

/** What `init` is called with, from the app's `import.meta.env`. */
export interface BrowserInitEnv {
  /** The app's report endpoint: its base plus `ERROR_REPORT_PATH`. */
  endpoint: string
  /** The deployed commit, `VITE_COMMIT_REF`. */
  release?: string | undefined
  /** Where the window events are heard. Defaults to `window`; tests inject one. */
  target?: EventTarget | undefined
}

export interface BrowserObservability {
  /**
   * Start reporting, once; later calls are no-ops.
   *
   * @returns a teardown that stops reporting and removes the listeners (used
   * by tests, so a module-level instance does not outlive its test file).
   */
  init(env: BrowserInitEnv): () => void
  /** Report a caught exception when initialised; otherwise a no-op. */
  captureException(
    error: unknown,
    context?: Record<string, unknown>,
    options?: CaptureOptions
  ): void
  /**
   * Install the deploy-skew reload guard (see {@link ChunkRecoveryDeps}). Call
   * it once, from the app's client entry, after `init` (a failure before `init` reloads unreported)
   * and before anything lazy is imported.
   *
   * @returns a teardown that removes the listener (used by tests).
   */
  installChunkRecovery(deps?: ChunkRecoveryDeps): () => void
}

/**
 * The most reports one page sends.
 * @internal
 */
export const MAX_REPORTS_PER_PAGE: number = 20

/**
 * The browser abandoning a cross-document view transition: noise that is not
 * the app's to fix, for an app's `ignoreErrors`.
 *
 * A same-origin navigation can run a cross-document view transition (a static site opts
 * in with `@view-transition { navigation: auto }`; a page that does not opt in
 * still receives the one the static site started). The promises that transition exposes
 * belong to the **user agent**, so there is no JS handle to `.catch()`: when
 * the browser abandons a transition it rejects one of them and the
 * `unhandledrejection` handler hears it. The navigation itself completes
 * normally either way. Five messages, one mechanism:
 *
 * - **`Transition was skipped`**: a second navigation superseded an in-flight
 *   transition (Chrome's wording).
 * - **`Skipping view transition`**: the same, worded `Skipping view transition
 *   because skipTransition() was called.` by WebKit and the iOS in-app
 *   browsers. The `skipTransition()` call is the browser's own.
 * - **`Skipped view transition`**: the browser gave one up by itself, worded
 *   `Skipped view transition due to viewport resize` (an `InvalidStateError`)
 *   when the window changed size mid-transition.
 * - **`Skipped ViewTransition`**: the same, worded `Skipped ViewTransition due
 *   to document being hidden` when the tab was left mid-transition.
 * - **`Transition was aborted because of invalid state`**: the document was
 *   made ineligible mid-transition, by being hidden, or (`ViewTransition
 *   opt-in disabled`) by being a page that does not opt in, as an app
 *   does not when a static page links into it. An `InvalidStateError`, so
 *   only the message identifies it.
 *
 * Matched as substrings of `${name}: ${message}`.
 */
export const ABANDONED_VIEW_TRANSITIONS: readonly string[] = [
  'Transition was skipped',
  'Skipping view transition',
  'Skipped view transition',
  'Skipped ViewTransition',
  'Transition was aborted because of invalid state'
]

/**
 * Noise every app drops, on top of its own `ignoreErrors`.
 *
 * - **`ResizeObserver loop`**: a `ResizeObserver` callback changed layout, so
 *   the browser deferred the rest of its notifications to the next frame and
 *   says so on the window's `error` event (Chrome: `ResizeObserver loop
 *   completed with undelivered notifications.`; older: `ResizeObserver loop
 *   limit exceeded`). The spec's own loop guard, not a failure: nothing is
 *   lost, and the event carries no error object, which is why it arrives as a
 *   `NonError`. Raised by the browser for observers the app does not own
 *   (React libraries, in-app browsers' WebViews) as readily as for its own.
 * - **`Script error.`**: an error thrown by a cross-origin script, which the
 *   browser masks down to these two words with no stack, file or line. The
 *   app's own scripts are same-origin, so it is never theirs, and there is
 *   nothing in it to act on.
 * - **`__gCrWeb`**: Chrome on iOS's own injected script, reached for in a
 *   frame it was not injected into (`Can't find variable: __gCrWeb`).
 * - **`window.ethereum`**: a wallet's injected script. Brave's built-in wallet on iOS runs
 *   `window.ethereum.selectedAddress = undefined` as an inline script in every
 *   page, and it throws where the wallet object is missing. Its stack names
 *   only the page itself (`global code@https://example.com/:1:16`), so the
 *   extension check below cannot see it. The app never reads `window.ethereum`.
 * - **`__firefox__`**: Brave on iOS is built on Firefox for iOS and injects
 *   its helpers (reader mode and the rest) the same way, under
 *   `window.__firefox__`; where that object is missing they throw
 *   (`Can't find variable: __firefox__`, `undefined is not an object
 *   (evaluating 'window.__firefox__.reader')`), with the same page-only stack.
 *   The app never reads it.
 *
 * Matched as substrings of `${name}: ${message}`.
 */
const BROWSER_NOISE = [
  'ResizeObserver loop',
  'NonError: Script error.',
  '__gCrWeb',
  'window.ethereum',
  '__firefox__'
]

/**
 * The URL schemes a browser extension's own scripts run under (Chromium,
 * Firefox, Safari).
 *
 * An extension's content script runs in the page, so its errors reach the
 * window's `error` and `unhandledrejection` events like the app's own: a
 * wallet extension's injected script failing to reach its background page
 * (`Failed to connect to MetaMask`) is the common one. Not the app's to fix.
 */
const EXTENSION_SCHEMES = [
  'chrome-extension://',
  'moz-extension://',
  'safari-web-extension://',
  // Safari masks an extension's script URLs as this.
  'webkit-masked-url://'
]

/**
 * Whether a stack is wholly an extension's: it names an extension script and
 * no page script. An error that passes through the app's code on its way is
 * kept, since that code may be the thing to fix.
 */
function isExtensionStack(stack: string | undefined): boolean {
  if (!stack) return false
  const urls = stack.match(/(?<![a-z-])[a-z-]{1,30}:\/\/[^\s)]+/g) ?? []
  return (
    urls.some(url => EXTENSION_SCHEMES.some(scheme => url.startsWith(scheme))) &&
    urls.every(url => EXTENSION_SCHEMES.some(scheme => url.startsWith(scheme)))
  )
}

/** A URL without its query or hash. */
function bare(url: string): string {
  return url.replace(/[?#].*$/, '')
}

/**
 * Whether a Trusted Types violation came from a script inline in the page
 * (its `sourceFile` is the document itself). The site's inline scripts are
 * all data (JSON-LD, the speculation rules, the embed JSON) and never reach a
 * sink, so such a report is a browser's own injected script: Edge on iOS
 * reads the page through `innerHTML` (samples like `Skip to content`, `⌘K`,
 * the page's `<head>`), with `sourceFile` the page and line 1. Not ours to
 * fix, and it would bury the sinks enforcing Trusted Types has to clear.
 */
function isInlineViolation(violation: SecurityPolicyViolationEvent): boolean {
  const page = violation.documentURI || currentPage()
  return !!violation.sourceFile && !!page && bare(violation.sourceFile) === bare(page)
}

/**
 * Whether a Trusted Types violation came from a script the site does not
 * serve: no `sourceFile` at all, a `blob:` URL, an extension or another
 * origin. Every script of a site loads from its own origin, so these are a
 * browser's or an extension's injected code (an `eval` in a `blob:` script,
 * an `innerHTML` of the whole page with no source file). On salvageunion.io
 * they were nearly every report.
 */
function isForeignViolation(violation: SecurityPolicyViolationEvent): boolean {
  const page = violation.documentURI || currentPage()
  if (!violation.sourceFile || !page) return true
  // A `blob:` URL carries its creator's origin, so it would pass the check below.
  if (violation.sourceFile.startsWith('blob:')) return true
  try {
    return new URL(violation.sourceFile).origin !== new URL(page).origin
  } catch {
    return true
  }
}

/** Long enough for any real message and a deep minified stack; the Worker reads 16 KB. */
const MAX_MESSAGE_CHARS = 1_000
const MAX_STACK_CHARS = 8_000
const MAX_CONTEXT_CHARS = 2_000

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/** Name, message and stack of anything thrown, an `Error` or not, with every URL in them bare. */
function describe(error: unknown): Pick<ErrorReport, 'name' | 'message' | 'stack'> {
  const described = describeRaw(error)
  return {
    name: described.name,
    message: bareUrls(described.message),
    stack: described.stack === undefined ? undefined : bareUrls(described.stack)
  }
}

function describeRaw(error: unknown): Pick<ErrorReport, 'name' | 'message' | 'stack'> {
  if (error instanceof Error) {
    return {
      name: error.name || 'Error',
      message: clip(error.message, MAX_MESSAGE_CHARS),
      stack: error.stack ? clip(error.stack, MAX_STACK_CHARS) : undefined
    }
  }
  let message: string
  try {
    message = typeof error === 'string' ? error : (JSON.stringify(error) ?? String(error))
  } catch {
    // A cycle or a BigInt: its string form will do.
    message = String(error)
  }
  return { name: 'NonError', message: clip(message, MAX_MESSAGE_CHARS) }
}

/** The context, when it serialises within its budget; otherwise a note saying why not. */
function boundedContext(
  context: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (!context) return undefined
  try {
    const json = JSON.stringify(context)
    if (json.length <= MAX_CONTEXT_CHARS) return context
    return { truncated: clip(json, MAX_CONTEXT_CHARS) }
  } catch {
    // A cycle in the context: the error is still worth sending without it.
    return { unserialisable: true }
  }
}

/** The page, without its query or hash: those can carry what is not ours to log. */
function currentPage(): string | undefined {
  const location = (globalThis as { location?: Location }).location
  return location ? `${location.origin}${location.pathname}` : undefined
}

function beacon(endpoint: string, body: string): void {
  const nav = (globalThis as { navigator?: Navigator }).navigator
  if (nav?.sendBeacon?.(endpoint, new Blob([body], { type: 'application/json' }))) return
  void fetch(endpoint, {
    method: 'POST',
    body,
    headers: { 'content-type': 'application/json' },
    keepalive: true
  }).catch(() => {
    // Reporting must never become the error: a report that fails is dropped.
  })
}

/**
 * sessionStorage key holding the epoch-ms of the last recovery reload.
 *
 * Session-scoped on purpose: the condition is "this tab is running a build the
 * server no longer has", which a new tab does not inherit. One name serves
 * both apps, because sessionStorage is per origin.
 */
const CHUNK_RELOAD_KEY = 'chunk-reload-at'

/**
 * How long a recovery reload suppresses the next one.
 *
 * A cooldown rather than a one-shot flag: a one-shot never rearms, so a second
 * deploy later in the same long-lived tab would go unhandled. A cooldown
 * rearms on its own and still makes a reload loop impossible — if the very
 * next load fails the same way, the error is left to surface instead.
 */
const RELOAD_COOLDOWN_MS = 20_000

/** Vite dispatches this with the failed import's error as `payload`. */
type PreloadErrorEvent = Event & { payload?: unknown }

/**
 * Chunk recovery — survive a deploy that lands while the page is open.
 *
 * Both apps are code-split, and every hashed chunk URL is valid only for the
 * build that emitted it. A page open across a deploy (or served from an older
 * cache) asks for chunk names the server no longer has. A reload is a
 * navigation, which boots current HTML naming current hashes, so the fix is to
 * notice and reload once.
 *
 * Deliberately narrow: it listens for Vite's own `vite:preloadError`, emitted
 * by the `__vitePreload` helper that wraps every dynamic import in the build.
 * A chunk that fails some other way (a `<script>` tag, a plain fetch) is not
 * covered.
 *
 * Offline, it does nothing: the chunk is not gone, only out of reach, and a
 * reload would swap an open page for the browser's own error page. The import
 * rejects as any other does, and the one reload is kept for a real stale chunk.
 *
 * Every field defaults to the browser's own; tests inject them.
 */
export interface ChunkRecoveryDeps {
  /** Where Vite dispatches `vite:preloadError`. Defaults to `window`. */
  target?: EventTarget | undefined
  /** Defaults to `sessionStorage`. */
  storage?: Storage | undefined
  /** Defaults to a hard reload. */
  reload?: (() => void) | undefined
  /** Defaults to `Date.now`. */
  now?: (() => number) | undefined
  /** Whether the browser has a network. Defaults to `navigator.onLine`. */
  online?: (() => boolean) | undefined
}

/**
 * sessionStorage throws rather than degrading in some privacy modes. A failed
 * read is `null`: no cooldown can be known, so recovery must not reload, or a
 * chunk that stays missing would reload the tab forever.
 */
function readLastReloadAt(storage: Storage | undefined): number | null {
  if (!storage) return null
  try {
    return Number(storage.getItem(CHUNK_RELOAD_KEY)) || 0
  } catch {
    return null
  }
}

/** `sessionStorage`, whose very read throws where storage is denied (a sandboxed frame). */
function sessionStorageOrNone(): Storage | undefined {
  try {
    return globalThis.sessionStorage
  } catch {
    return undefined
  }
}

/** Whether the reload's time was recorded: without it there is no loop guard, so no reload. */
function writeLastReloadAt(storage: Storage | undefined, at: number): boolean {
  if (!storage) return false
  try {
    storage.setItem(CHUNK_RELOAD_KEY, String(at))
    return true
  } catch {
    return false
  }
}

/**
 * Build one app's browser observability. Until `init`, and forever in a build
 * that never calls it, `captureException` is a silent no-op — capturing is
 * never an error.
 */
export function createBrowserObservability(
  config: BrowserObservabilityConfig = {}
): BrowserObservability {
  const transport = config.transport ?? beacon
  const ignored = [...BROWSER_NOISE, ...(config.ignoreErrors ?? [])]
  let endpoint: string | null = null
  let release: string | undefined
  let sent = 0
  // Set by `installChunkRecovery` once a recovery reload is on its way. Every
  // error this page raises after that is the same deploy skew: the app's
  // router, given a lazy route whose chunk failed, renders it with no
  // component and its boundary catches `reading 'component'`. The reload
  // replaces the page, so none of it is worth a report.
  let reloadScheduled = false
  // An error seen by two handlers (a chunk failure, then its boundary) is one report.
  let reported = new WeakSet<object>()

  function captureException(
    error: unknown,
    context?: Record<string, unknown>,
    options?: CaptureOptions
  ): void {
    if (endpoint === null || reloadScheduled || sent >= MAX_REPORTS_PER_PAGE) return
    if (typeof error === 'object' && error !== null) {
      if (reported.has(error)) return
      reported.add(error)
    }
    const described = describe(error)
    const label = `${described.name}: ${described.message}`
    if (ignored.some(fragment => label.includes(fragment))) return
    if (isExtensionStack(described.stack)) return

    const report: ErrorReport = {
      ...described,
      url: currentPage(),
      release,
      context: boundedContext(context),
      tags: options?.tags,
      fingerprint: options?.fingerprint
    }
    sent += 1
    try {
      transport(endpoint, JSON.stringify(report))
    } catch {
      // Reporting must never become the error: a report that fails is dropped.
    }
  }

  return {
    init(env) {
      if (endpoint !== null) return () => undefined
      endpoint = env.endpoint
      // `||` so an empty string (unset locally) omits the release rather than naming one "".
      release = env.release || undefined
      const target = env.target ?? globalThis
      const onError = (event: Event) => {
        const { error, message } = event as ErrorEvent
        captureException(error ?? message, undefined, { tags: { handler: 'error' } })
      }
      const onRejection = (event: Event) => {
        captureException((event as PromiseRejectionEvent).reason, undefined, {
          tags: { handler: 'unhandledrejection' }
        })
      }
      // `_headers` asks for Trusted Types in report-only mode: a sink fed a
      // plain string (`innerHTML = …`) is let through and reported here, so
      // the site can see what enforcing would break before it does.
      const onViolation = (event: Event) => {
        const violation = event as SecurityPolicyViolationEvent
        if (violation.disposition !== 'report') return
        if (!violation.effectiveDirective.startsWith('require-trusted-types-for')) return
        if (isInlineViolation(violation)) return
        if (isForeignViolation(violation)) return
        captureException(
          // Never the violation's `sample`: it is the start of the string the sink was fed,
          // which can be what a player wrote.
          `${violation.effectiveDirective} ${bare(violation.sourceFile)}:${violation.lineNumber}`,
          undefined,
          { fingerprint: ['trusted-types-report'], tags: { handler: 'securitypolicyviolation' } }
        )
      }
      target.addEventListener('error', onError)
      target.addEventListener('unhandledrejection', onRejection)
      target.addEventListener('securitypolicyviolation', onViolation)
      return () => {
        target.removeEventListener('error', onError)
        target.removeEventListener('unhandledrejection', onRejection)
        target.removeEventListener('securitypolicyviolation', onViolation)
        endpoint = null
        sent = 0
        reloadScheduled = false
        reported = new WeakSet<object>()
      }
    },
    captureException,
    installChunkRecovery(deps = {}) {
      // `globalThis` is `window` in a page.
      const target = deps.target ?? globalThis
      const storage: Storage | undefined = deps.storage ?? sessionStorageOrNone()
      const reload = deps.reload ?? (() => globalThis.location.reload())
      const now = deps.now ?? Date.now
      // Only a plain `false` is offline: where there is no answer, recovery goes on.
      const online = deps.online ?? (() => globalThis.navigator?.onLine !== false)
      // Per document (`reloadScheduled`, above): once a reload is on its way,
      // every later chunk failure in this page is the same deploy skew.
      // Without it a page that fails several imports at once would report one
      // `recovered: true` and then a `recovered: false` per sibling, for a page
      // that did recover.

      const onPreloadError = (event: Event) => {
        if (reloadScheduled) {
          event.preventDefault()
          return
        }
        if (!online()) return
        const error = (event as PreloadErrorEvent).payload ?? event
        const at = now()
        const last = readLastReloadAt(storage)
        const since = last === null ? null : at - last
        // A stored time in the future (the clock moved back) is no recent reload.
        const cooled = since !== null && (since < 0 || since >= RELOAD_COOLDOWN_MS)
        const willReload = cooled && writeLastReloadAt(storage, at)

        // Reported either way: a failure that reloads is invisible to the user
        // and would otherwise be invisible to us too. A fixed fingerprint,
        // because the message carries a bundle hash and grouping by it
        // would mint a new issue per deploy.
        captureException(
          error,
          { recovered: willReload, msSinceLastReload: since },
          { fingerprint: ['chunk-preload-error'], tags: { recovered: String(willReload) } }
        )

        // A second failure inside the cooldown: stop, and let Vite rethrow so
        // the app's error handling shows it rather than looping.
        if (!willReload) return

        reloadScheduled = true
        // A reload the page survived (a "Stay on page" prompt) must not silence it for good.
        setTimeout(() => {
          reloadScheduled = false
        }, RELOAD_COOLDOWN_MS)
        // Suppress Vite's rethrow — this is being handled by reloading.
        event.preventDefault()
        reload()
      }

      target.addEventListener('vite:preloadError', onPreloadError)
      return () => {
        target.removeEventListener('vite:preloadError', onPreloadError)
      }
    }
  }
}

/**
 * An inline head script that reloads a page whose own stylesheet or script fails while it first
 * loads, before any code of the app runs to notice ({@link ChunkRecoveryDeps} covers the rest).
 *
 * For the seconds a deploy takes to reach everywhere: the new HTML can come from one place and
 * its stylesheet be asked of another still on the old release. A deploy that carries the last
 * release's files (`kithtown gates carry-assets`) covers old HTML on a new release, not this.
 *
 * Put it in the head ahead of every stylesheet and script. It hears same-origin
 * `<link rel="stylesheet">` and `<script src>` alone, until the page's `load`; it tries three
 * times, 1.5 seconds apart, then leaves the page as it is until five minutes after the last.
 * Offline, or with no session storage to count in, it does nothing.
 */
export function firstLoadHeadScript(): string {
  // `first-load-reloads`: how often this tab has reloaded for this, and when last.
  return `(function(){var w=0;function f(e){var t=e.target,u=t&&(t.tagName==='SCRIPT'?t.src:t.tagName==='LINK'&&t.rel==='stylesheet'?t.href:'');if(!u||w||u.indexOf(location.origin+'/')||navigator.onLine===false)return;try{var n=Date.now(),s=JSON.parse(sessionStorage.getItem('first-load-reloads')||'null');if(!s||!(n-s.at>=0&&n-s.at<300000))s={n:0};if(s.n>=3)return;s.n++;s.at=n;sessionStorage.setItem('first-load-reloads',JSON.stringify(s))}catch(x){return}w=1;setTimeout(function(){location.reload()},1500)}addEventListener('error',f,true);addEventListener('load',function(){removeEventListener('error',f,true)})})()`
}
