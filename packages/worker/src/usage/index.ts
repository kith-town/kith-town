/**
 * Which parts of a site get used, counted without knowing who: one data point
 * per page view or named event in Workers Analytics Engine, holding the site,
 * the kind, and a route with its ids taken out. Never a cookie, an address, an
 * account, a query or a hash: nothing here can tell one visitor from another.
 *
 * The browser half (`@kithtown/worker/usage/browser`) posts each page view to
 * {@link USAGE_PATH}; {@link handleUsage} checks it and writes the point. A
 * Worker that wants to count something itself (a bot command, a save) calls
 * {@link countUsage}. Without a binding nothing is written and nothing fails.
 */

/** The slice of an Analytics Engine dataset binding this uses. */
export interface UsageDataset {
  writeDataPoint(point: { indexes?: string[]; blobs?: string[]; doubles?: number[] }): void
}

/** Where the browser posts a page view, under the app's base. */
export const USAGE_PATH = '/__usage'

/**
 * The longest route kept, in characters: anything longer is cut.
 * @internal
 */
export const MAX_ROUTE = 120

/** The largest body {@link handleUsage} reads, in bytes. */
const MAX_USAGE_BYTES = 1024

/** What one point says. */
export interface UsageEvent {
  /** `view` for a page view, or a site's own event name (`sheet-saved`, `bot:roll`). */
  event: string
  /** The route, ids already taken out: `/campaigns/:id/`. */
  route: string
}

/** How a site names its routes. */
export interface UsageOptions {
  /** The site, as its data points are indexed: `duality.town`. */
  site: string
  /**
   * The route a path counts as. Default {@link routeOf}: ids taken out. A site
   * whose paths hold names (a character's, a campaign's) passes its own, so a
   * name is never written.
   */
  route?: (path: string) => string
}

const NUMBER_OR_UUID = /^(?:\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

/**
 * Whether a segment names one thing rather than a kind of page: a number, a
 * UUID, anything mixing digits and letters with no hyphen (an invite code, at
 * any length), anything mixing upper and lower case, or 16 or more characters
 * with no hyphen. A slug, lowercase words joined by hyphens, is a page and
 * stays: `/adversaries/jagged-knife-bandit/`.
 */
function isIdSegment(segment: string): boolean {
  if (NUMBER_OR_UUID.test(segment)) return true
  if (/[A-Z]/.test(segment) && /[a-z]/.test(segment)) return true
  if (segment.includes('-')) return false
  return (/\d/.test(segment) && /[a-z]/i.test(segment)) || segment.length >= 16
}

/** A segment kept as written: lowercase words joined by hyphens, perhaps a file extension. */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.(?:html|xml|json|txt|png|svg|pdf|webmanifest))?$/

/**
 * A path as a route: its query and hash dropped, cut to {@link MAX_ROUTE}, and
 * every segment that is not a plain slug or a placeholder (`:name`) (or is an id, {@link isIdSegment})
 * written `:id`, so an email, a capitalised name or an encoded phrase never
 * reaches the dataset. A lowercase slug that is still a person's or a
 * table's (a character's name, a word-list invite code like `brisk-otter-42`)
 * looks like any page: the site takes it out with {@link UsageOptions.route}. Anything that is not a site path is `/`.
 */
export function routeOf(path: string): string {
  const bare = path.split(/[?#]/)[0] ?? '/'
  if (!bare.startsWith('/') || bare.startsWith('//')) return '/'
  const route = bare
    .split('/')
    .map(segment =>
      segment === '' ||
      /^:[A-Za-z][A-Za-z0-9_]*$/.test(segment) ||
      (SLUG.test(segment) && !isIdSegment(segment))
        ? segment
        : ':id'
    )
    .join('/')
  return route.length > MAX_ROUTE ? route.slice(0, MAX_ROUTE) : route
}

/**
 * An event name as written: lowercase words, digits, `-`, `:` and `.`, at most 40.
 * @internal
 */
export function usageEventName(raw: string): string | null {
  return /^[a-z][a-z0-9:.-]{0,39}$/.test(raw) ? raw : null
}

/**
 * Write one point: `indexes` the site, `blobs` the event and route, `doubles` one.
 * @internal
 */
export function countUsage(
  dataset: UsageDataset | undefined,
  site: string,
  { event, route }: UsageEvent
): void {
  const name = usageEventName(event)
  if (dataset === undefined || name === null) return
  try {
    dataset.writeDataPoint({ indexes: [site], blobs: [name, routeOf(route)], doubles: [1] })
  } catch {
    // Counting never breaks a request.
  }
}

/**
 * `POST {base}/__usage` from the site's own page: `{ "path": "/build/" }` (a
 * view) or `{ "event": "sheet-saved", "path": … }`. Answers 204 whatever
 * happens, so the browser has nothing to retry; a request from no page of
 * this site's own (another origin, or none), or larger than
 * {@link MAX_USAGE_BYTES}, is refused.
 */
export async function handleUsage(
  request: Request,
  dataset: UsageDataset | undefined,
  options: UsageOptions
): Promise<Response> {
  if (request.method !== 'POST')
    return new Response(null, { status: 405, headers: { allow: 'POST' } })
  // Only the site's own pages: by their origin, or the browser's word that
  // the request is same-origin (a page whose Referrer-Policy sends `null`).
  const origin = request.headers.get('origin')
  const own =
    origin === new URL(request.url).origin ||
    ((origin === null || origin === 'null') &&
      request.headers.get('sec-fetch-site') === 'same-origin')
  if (!own) return new Response(null, { status: 403 })
  // A body says its length, or is read only up to the cap: never more.
  const declared = request.headers.get('content-length')
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > MAX_USAGE_BYTES))
    return new Response(null, { status: 413 })
  const text = await readCapped(request, MAX_USAGE_BYTES)
  if (text === null) return new Response(null, { status: 413 })
  let body: { path?: unknown; event?: unknown } = {}
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed === 'object' && parsed !== null) body = parsed as typeof body
  } catch {
    return new Response(null, { status: 204 })
  }
  if (typeof body.path === 'string') {
    const route = (options.route ?? routeOf)(body.path)
    countUsage(dataset, options.site, {
      event: typeof body.event === 'string' ? body.event : 'view',
      route
    })
  }
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
}

/** A request's body as text, or null once it passes `cap` bytes (reading stops there). */
async function readCapped(request: Request, cap: number): Promise<string | null> {
  if (request.body === null) return ''
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > cap) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    all.set(chunk, at)
    at += chunk.byteLength
  }
  return new TextDecoder().decode(all)
}
