/**
 * One game's service worker. The same script is registered once per game, each
 * time scoped to that game's path (`/campaigns/<slug>`, web/src/pwa.ts), so every
 * game installs as its own app with its own cache, and none sees another's.
 *
 * What it does, and no more:
 * - a page load in the game goes to the network first, and when there is no
 *   network gets the last copy of that page, or of the game's home base, or a
 *   short offline note;
 * - the site's built files and uploaded art never change at a URL, so they come
 *   from the cache once seen;
 * - the site's own views under `/api/v1` (SITE_VIEWS) go to the network first
 *   and fall back to the last answer, so the game reads as it last did, marked
 *   by its own "as of". Nothing else of `/v1` (your inbox, `/me`) is kept, and
 *   every kept answer is forgotten when whoever is signed in changes.
 *
 * Campaigns were at `/games/<slug>` before. A browser keeps the worker it registered there, and
 * fetches this script for it: that one hands over what it kept, and sends each page load to the
 * campaign's address now, where the other answers, offline too.
 *
 * Only GETs on this origin are touched. Nothing is ever written offline.
 */
const VERSION = 3
const SCOPE = new URL(self.registration.scope).pathname.replace(/\/$/, '')
const CACHE = `kith-game:${SCOPE}:v${VERSION}`

/** Exactly this game: the scope is a string prefix, so `/campaigns/root` would also match `/campaigns/root-two`. */
const inGame = path => path === SCOPE || path.startsWith(`${SCOPE}/`)
/** The campaign's address now, where this worker is one left at its old address. */
const MOVED = SCOPE.startsWith('/games/') ? SCOPE.replace('/games/', '/campaigns/') : null
/** The site's views (src/api/v1/site.ts): the only API answers kept for offline. */
const SITE_VIEWS = [
  '/api/v1/session',
  '/api/v1/listings',
  '/api/v1/tables/',
  '/api/v1/games',
  '/api/v1/copy',
  '/api/v1/homes',
  '/api/v1/agenda'
]
/** A stop sign is as it is now or not known: an old answer would hide a pause, or keep one up. */
const stopSign = path => /^\/api\/v1\/homes\/[^/]+\/stop$/.test(path)
const siteView = path =>
  !stopSign(path) &&
  SITE_VIEWS.some(p => path === p || path.startsWith(p.endsWith('/') ? p : `${p}/`))
const immutable = path => path.startsWith('/assets/') || path.startsWith('/media/')

self.addEventListener('install', event => {
  self.skipWaiting()
  if (MOVED) return
  event.waitUntil(
    caches
      .open(CACHE)
      .then(cache => cache.add(new Request(SCOPE, { credentials: 'include' })))
      .catch(() => undefined)
  )
})

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const mine = `kith-game:${SCOPE}:`
      if (MOVED) await handOver()
      for (const name of await caches.keys()) {
        if (name.startsWith(mine) && (MOVED || name !== CACHE)) await caches.delete(name)
      }
      await self.clients.claim()
    })()
  )
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (MOVED) {
    if (request.mode === 'navigate' && inGame(url.pathname))
      event.respondWith(
        Response.redirect(
          `${url.origin}${MOVED}${url.pathname.slice(SCOPE.length)}${url.search}`,
          302
        )
      )
    return
  }
  if (request.mode === 'navigate') {
    if (inGame(url.pathname)) event.respondWith(page(request))
    return
  }
  if (immutable(url.pathname)) return event.respondWith(cacheFirst(request))
  if (siteView(url.pathname)) return event.respondWith(networkFirst(request, url))
})

/**
 * What was kept at the old address, for the worker at the new one: only what it has none of yet,
 * and no page, since the site as it was then doesn't know the new address.
 */
async function handOver() {
  const from = await caches.open(CACHE)
  const to = await caches.open(`kith-game:${MOVED}:v${VERSION}`)
  const session = '/api/v1/session'
  const now = await to.match(session)
  // Somebody else has signed in since: nothing the last one saw goes along.
  const same = !now || (await whoIs(now)) === (await whoIs(await from.match(session)))
  for (const key of await from.keys()) {
    const { pathname } = new URL(key.url)
    if (inGame(pathname) || (!same && !immutable(pathname))) continue
    const kept = await from.match(key)
    if (kept && !(await to.match(key))) await to.put(key, kept)
  }
}

async function page(request) {
  const cache = await caches.open(CACHE)
  try {
    const response = await fetch(request)
    if (response.ok) await cache.put(request, response.clone())
    return response
  } catch {
    return (
      (await cache.match(request, { ignoreSearch: true })) ??
      (await cache.match(SCOPE)) ??
      offline()
    )
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(request)
  if (hit) return hit
  const response = await fetch(request)
  // Only what the server says never changes: a game icon's stand-in is briefly
  // cached so the real cut replaces it, and must not be kept here for good.
  if (
    response.ok &&
    (request.url.includes('/assets/') ||
      /immutable/.test(response.headers.get('cache-control') ?? ''))
  ) {
    await cache.put(request, response.clone())
  }
  return response
}

async function networkFirst(request, url) {
  const cache = await caches.open(CACHE)
  try {
    const response = await fetch(request)
    if (response.ok) {
      // Signed out, or somebody else signed in, since the last answer: nothing seen as them may be shown offline afterwards.
      if (
        url.pathname === '/api/v1/session' &&
        (await whoIs(await cache.match(request))) !== (await whoIs(response.clone()))
      ) {
        await forgetApi(cache)
      }
      await cache.put(request, response.clone())
    }
    return response
  } catch {
    return (
      (await cache.match(request)) ??
      Response.json(
        { error: "You're offline, and Kith.town has no copy of this yet." },
        { status: 503 }
      )
    )
  }
}

/** Who a `/session` answer says is signed in, or null. */
async function whoIs(response) {
  if (!response) return null
  try {
    const body = await response.json()
    return body.signedIn === true ? (body.user?.id ?? null) : null
  } catch {
    return null
  }
}

async function forgetApi(cache) {
  for (const key of await cache.keys()) {
    if (new URL(key.url).pathname.startsWith('/api/v1/')) await cache.delete(key)
  }
}

function offline() {
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#160f0b;color:#fff6ec;font:16px/1.5 "Hanken Grotesk",system-ui,sans-serif;padding:16px;text-align:center}a{color:#ff9a66}</style></head>
<body><main><h1>You're offline</h1><p>This game will be here when you're back online.</p><p><a href="${SCOPE}">Try again</a></p></main></body></html>`
  return new Response(body, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  })
}
