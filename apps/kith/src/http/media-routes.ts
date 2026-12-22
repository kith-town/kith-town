import { Hono } from 'hono'
import type { Env } from '../env.ts'
import { media } from '../cms/client.ts'
import { squareIcon } from './game-apps.ts'
import { cardImage } from './social-card.ts'

export function mediaRoutes() {
  const routes = new Hono<{ Bindings: Env }>()
  // Uploaded media from the MEDIA bucket (a hero, a cover, a sound): the URLs
  // src/cms/content.ts's mediaUrl makes. An upload gets a fresh key, so a copy
  // never changes, and browsers may keep it.
  /** A game's app icon, cut square from its art (src/http/game-apps.ts). */
  routes.get('/:key/app-icon/:size', c =>
    squareIcon(c.env, c.req.raw, c.req.param('key'), c.req.param('size'))
  )
  // The path before the Kith table was drawn on: apps installed then still ask for it.
  routes.get('/:key/icon/:size', c =>
    squareIcon(c.env, c.req.raw, c.req.param('key'), c.req.param('size'))
  )
  /** A game's link preview image, cut to 1200x630 from its art (src/http/social-card.ts). */
  routes.get('/:key/card', c => cardImage(c.env, c.req.raw, c.req.param('key')))

  routes.get('/:key', async c => {
    const file = await media(c.env, c.req.param('key'), c.req.raw)
    if (!file) return c.text('Not found', 404)
    const out = new Response(file.body, file)
    out.headers.set('Cache-Control', 'public, max-age=31536000, immutable')
    out.headers.delete('Set-Cookie')
    return out
  })
  return routes
}
