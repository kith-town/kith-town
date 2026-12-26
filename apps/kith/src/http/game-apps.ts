import { Hono, type Context } from 'hono'
import type { Env } from '../env.ts'
import { ICON_SIZES, iconCut, servedCut, type IconSize } from '../cms/media-cuts.ts'
import { isSitePage } from '../site-pages.ts'
import { asNotFound } from './site-page.ts'
import { tabTitle, withSocialCard } from './social-card.ts'
import {
  gameApp,
  iconUrl,
  installName,
  manifestFor,
  scopeOf,
  type GameApp
} from '../hub/game-app.ts'
import { circleCard } from '../hub/social-card.ts'
import { sessionFrom } from '../console/session.ts'
import type { Viewer } from '../hub/visibility.ts'
import { siteViewer } from '../api/v1/viewer.ts'

/**
 * The Worker's part in each game being its own installable app
 * (src/hub/game-app.ts): the manifest, the page a game's URLs load with its
 * manifest already linked, and the square icons cut from the game's art.
 *
 * What each of these says depends on who is asking, as the home base does, so
 * none of it is cached anywhere but the asker's own browser.
 */
const PRIVATE = { 'Cache-Control': 'private, no-cache', Vary: 'Cookie' }

export function gameAppRoutes() {
  const games = new Hono<{ Bindings: Env }>()

  games.get('/:slug/manifest.webmanifest', async c => {
    const app = await gameApp(
      c.env,
      c.req.param('slug'),
      await viewerOf(c.env, c.req.header('cookie'))
    )
    if (!app) return c.json({ error: 'You can’t open this game, or it’s gone.' }, 404, PRIVATE)
    return c.body(JSON.stringify(manifestFor(app)), 200, {
      ...PRIVATE,
      'Content-Type': 'application/manifest+json'
    })
  })

  /**
   * A page load anywhere in a game: the site, as for any other path, with the
   * game's manifest linked from the first byte. Linking it from the app once it
   * has booted works in Chrome, but iOS only reads what the page arrived with.
   * A game the viewer may not see gets the site untouched, and the site says
   * "Nothing here" exactly as it does for a game that is not there.
   */
  const page = async (c: Context<{ Bindings: Env }>) => {
    // Unconditional: a 304 would let the browser keep a copy without this game's manifest.
    const headers = new Headers(c.req.raw.headers)
    headers.delete('if-none-match')
    headers.delete('if-modified-since')
    const site = await c.env.ASSETS.fetch(new Request(new URL('/', c.req.raw.url), { headers }))
    if (!site.ok || !site.headers.get('content-type')?.includes('text/html')) return site
    const app = await gameApp(
      c.env,
      c.req.param('slug') ?? '',
      await viewerOf(c.env, c.req.header('cookie'))
    )
    // The preview is the public card whoever asks (src/hub/social-card.ts), so it is decided apart from `app`.
    const shared = await withSocialCard(c.env, site, c.req.param('slug') ?? '', new URL(c.req.url))
    const drawn = app ? withManifest(shared, app) : new Response(shared.body, shared)
    const out = isSitePage(new URL(c.req.url).pathname) ? drawn : asNotFound(drawn)
    for (const [k, v] of Object.entries(PRIVATE)) out.headers.set(k, v)
    return out
  }
  games.get('/:slug', page)
  games.get('/:slug/*', page)

  return games
}

/** A circle's public page: the site, with the circle's name in its title and its link preview. */
export async function circlePage(env: Env, request: Request, slug: string): Promise<Response> {
  const headers = new Headers(request.headers)
  headers.delete('if-none-match')
  headers.delete('if-modified-since')
  const site = await env.ASSETS.fetch(new Request(new URL('/', request.url), { headers }))
  if (!site.ok || !site.headers.get('content-type')?.includes('text/html')) return site
  const page = await withSocialCard(env, site, slug, new URL(request.url), circleCard)
  const out = new Response(page.body, page)
  out.headers.set('Cache-Control', 'no-cache')
  out.headers.delete('etag')
  return out
}

/**
 * A game's app icon: its art cut square with the Kith table drawn over it,
 * made when the art was uploaded (src/cms/media-cuts.ts). Without that cut,
 * Kith's own icon.
 */
export async function squareIcon(
  env: Env,
  request: Request,
  key: string,
  rawSize: string
): Promise<Response> {
  const size = ICON_SIZES.find(s => String(s) === rawSize)
  if (!size) return new Response('Not found', { status: 404 })
  return servedCut(env, request, key, iconCut(size), kithIcon(size))
}

function kithIcon(size: IconSize): string {
  return iconUrl({ slug: '', name: '', description: null, iconKey: null }, size)
}

function withManifest(site: Response, app: GameApp): Response {
  const name = escapeHtml(installName(app))
  const scope = scopeOf(app.slug)
  return new HTMLRewriter()
    .on('title', { element: el => void el.setInnerContent(tabTitle(app.name)) })
    .on('link[rel="apple-touch-icon"]', {
      element: el => void el.setAttribute('href', iconUrl(app, 180))
    })
    .on('head', {
      element: el => {
        el.append(
          // Same origin, but a manifest is fetched without cookies unless told
          // otherwise, and which games exist depends on who is signed in.
          `<link rel="manifest" href="${scope}/manifest.webmanifest" crossorigin="use-credentials" />` +
            `<meta name="apple-mobile-web-app-capable" content="yes" />` +
            `<meta name="mobile-web-app-capable" content="yes" />` +
            `<meta name="apple-mobile-web-app-title" content="${name}" />`,
          { html: true }
        )
      }
    })
    .transform(new Response(site.body, site))
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`)
}

/** Who is asking, off the session cookie, with every circle they run (as the hub reads). */
async function viewerOf(env: Env, cookie: string | undefined): Promise<Viewer> {
  const session = await sessionFrom(env, cookie, new Date())
  return siteViewer(env, session?.userId)
}
