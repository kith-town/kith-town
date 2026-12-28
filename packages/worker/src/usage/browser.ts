/**
 * The page half of usage counting (`@kithtown/worker/usage`): each page view,
 * as its path alone, sent to the site's own Worker with `sendBeacon`. No
 * cookie, no storage, no id: a view is a path and nothing else. A browser
 * that asks not to be tracked (Global Privacy Control or Do Not Track) sends
 * nothing.
 */

import { USAGE_PATH } from './index'

export { USAGE_PATH }

/** Where views go: the app's base (`/build`) joined to {@link USAGE_PATH}. */
export interface CountOptions {
  /** The app's base path, no trailing slash. Default the site root. */
  base?: string
}

/**
 * Whether this browser asked not to be tracked.
 * @internal
 */
export function optedOut(nav: Navigator | undefined = globalThis.navigator): boolean {
  if (nav === undefined) return true
  const n = nav as Navigator & { globalPrivacyControl?: boolean }
  return n.globalPrivacyControl === true || n.doNotTrack === '1'
}

function send(body: Record<string, string>, options: CountOptions): void {
  const nav = globalThis.navigator
  if (optedOut(nav) || typeof nav.sendBeacon !== 'function') return
  try {
    // A plain string goes as text/plain, which every browser's beacon sends
    // without a preflight; the Worker reads the text as JSON whatever its type.
    nav.sendBeacon(`${options.base ?? ''}${USAGE_PATH}`, JSON.stringify(body))
  } catch {
    // A view that cannot be sent is dropped.
  }
}

/** Count one view of `path` (default this page's path, never its query or hash). */
function countView(
  path: string = globalThis.location?.pathname ?? '/',
  options: CountOptions = {}
): void {
  send({ path }, options)
}

/**
 * Count this page now, then every later view: a single-page app's
 * `history.pushState` and back or forward, and Astro's `astro:page-load`.
 * The same path twice in a row is one view. A page the browser drew ahead of a
 * click counts once it is opened. Returns a function that stops.
 */
export function countViews(options: CountOptions = {}): () => void {
  let last: string | null = null
  let stopped = false
  const document = globalThis.document as (Document & { prerendering?: boolean }) | undefined
  const view = (): void => {
    if (stopped || document?.prerendering) return
    const path = globalThis.location?.pathname ?? '/'
    if (path === last) return
    last = path
    countView(path, options)
  }
  view()
  const history: History | undefined = globalThis.history
  const push: History['pushState'] | undefined = history?.pushState
  const wrapped = function (this: History, ...args: Parameters<History['pushState']>): void {
    push?.apply(this, args)
    queueMicrotask(view)
  }
  if (history !== undefined && push !== undefined) history.pushState = wrapped
  globalThis.addEventListener?.('popstate', view)
  document?.addEventListener('astro:page-load', view)
  document?.addEventListener('prerenderingchange', view)
  return () => {
    stopped = true
    // Only our own wrapper is taken off: one installed after it stays.
    if (history !== undefined && push !== undefined && history.pushState === wrapped)
      history.pushState = push
    globalThis.removeEventListener?.('popstate', view)
    document?.removeEventListener('astro:page-load', view)
    document?.removeEventListener('prerenderingchange', view)
  }
}
