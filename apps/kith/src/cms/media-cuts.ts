import type { Env } from '../env.ts'
import { MEDIA_KEY, media } from './media.ts'

/**
 * The sizes Kith cuts an uploaded image to: a game's link preview card and its
 * app icons. Each is made once, when the image is uploaded, and kept in the
 * MEDIA bucket beside it; a request only ever reads a kept cut, so nothing is
 * resized on request (Cloudflare Images counts every transformation).
 */

/** The size every preview image is cut to: what Discord and the rest show large. */
export const CARD_WIDTH = 1200
export const CARD_HEIGHT = 630

export const ICON_SIZES = [180, 192, 512] as const
export type IconSize = (typeof ICON_SIZES)[number]

/** One cut of an upload: its name, its size, and what it is written as. */
export interface Cut {
  name: string
  width: number
  height: number
  format: 'image/png' | 'image/jpeg'
  /** One of Kith's own images, drawn over the whole cut at its size. */
  overlay?: string
}

export const CARD_CUT: Cut = {
  name: 'card',
  width: CARD_WIDTH,
  height: CARD_HEIGHT,
  format: 'image/jpeg'
}

/** A game's app icon: its art cut square, with the Kith table (public/icon-ring.png) drawn over it. */
export function iconCut(size: IconSize): Cut {
  return {
    name: `app-icon/${size}`,
    width: size,
    height: size,
    format: 'image/png',
    overlay: '/icon-ring.png'
  }
}

export const CUTS: readonly Cut[] = [CARD_CUT, ...ICON_SIZES.map(iconCut)]

/**
 * Where a cut is kept. The slash keeps it out of `/media/<key>`, whose keys
 * never hold one, so the bucket's cuts are read only through {@link servedCut}.
 */
export function cutKey(key: string, cut: Cut): string {
  return `cut/${key}/${cut.name}`
}

/** Whether an upload of this type gets cuts: the still images Images can read. */
export function cutsImage(type: string): boolean {
  return /^image\/(png|jpeg|webp|avif|gif)$/.test(type)
}

/**
 * Cut a just-uploaded image to every size in {@link CUTS} and keep each in the
 * MEDIA bucket. Never throws: an upload stands without its cuts, and a page
 * then shows Kith's own image in their place. Answers the cuts that failed.
 */
export async function bakeCuts(
  env: Env,
  key: string,
  body: ArrayBuffer,
  cuts: readonly Cut[] = CUTS
): Promise<string[]> {
  if (!env.IMAGES || !env.MEDIA) return []
  const failed: string[] = []
  for (const cut of cuts) {
    try {
      let image = env.IMAGES.input(new Blob([body]).stream()).transform({
        width: cut.width,
        height: cut.height,
        fit: 'cover',
        gravity: 'auto'
      })
      if (cut.overlay) {
        const over = await env.ASSETS.fetch(new Request(new URL(cut.overlay, 'https://kith.town')))
        if (!over.ok || !over.body) throw new Error(`no overlay at ${cut.overlay}`)
        image = image.draw(
          env.IMAGES.input(over.body).transform({ width: cut.width, height: cut.height }),
          { top: 0, left: 0 }
        )
      }
      const out = await image.output({
        format: cut.format,
        ...(cut.format === 'image/jpeg' ? { quality: 85 } : {})
      })
      await env.MEDIA.put(cutKey(key, cut), await out.response().arrayBuffer(), {
        httpMetadata: {
          contentType: cut.format,
          cacheControl: 'public, max-age=31536000, immutable'
        }
      })
    } catch (error) {
      console.error('media cut failed', key, cut.name, error)
      failed.push(cut.name)
    }
  }
  return failed
}

export const CUTS_JOB = 'media.cuts'
/** Fewer than it takes to raise an alert (`src/obs/job-alert.ts`). */
const CUT_TRIES = 4

/**
 * The cuts an upload from before they were made at upload still lacks
 * (`drizzle/0091_cut_old_covers.sql`). Throws when one fails, to be tried again, a few times:
 * an image Cloudflare can't read never will be, and its page keeps Kith's own in its place.
 */
export async function bakeMissingCuts(
  env: Env,
  payload: Record<string, unknown>,
  /** How often it was tried before. */
  tries = 0
): Promise<void> {
  const { key } = payload as { key: string }
  if (!env.IMAGES || !env.MEDIA || !MEDIA_KEY.test(key)) return
  const { objects } = await env.MEDIA.list({ prefix: `cut/${key}/` })
  const kept = new Set(objects.map(object => object.key))
  const missing = CUTS.filter(cut => !kept.has(cutKey(key, cut)))
  if (missing.length === 0) return
  const file = await media(env, key)
  // `media` answers null for a read that failed, too.
  if (!file && (await env.MEDIA.head(key))) throw new Error(`${key} was not read`)
  if (!file || !cutsImage(file.headers.get('content-type') ?? '')) return
  const failed = await bakeCuts(env, key, await file.arrayBuffer(), missing)
  if (failed.length > 0 && tries < CUT_TRIES - 1)
    throw new Error(`${key} was not cut to ${failed.join(', ')}`)
}

/**
 * The kept cut of an upload, or Kith's own `fallback` image when there is none
 * (an upload Images could not read, or local dev without the binding), briefly
 * cached so a cut kept later is picked up.
 */
export async function servedCut(
  env: Env,
  request: Request,
  key: string,
  cut: Cut,
  fallback: string
): Promise<Response> {
  if (!MEDIA_KEY.test(key)) return new Response('Not found', { status: 404 })
  const kept = await env.MEDIA?.get(cutKey(key, cut)).catch((error: unknown) => {
    console.error('media cut: reading R2 failed', error)
    return null
  })
  if (kept) {
    return new Response(kept.body, {
      headers: {
        'Content-Type': cut.format,
        'Cache-Control': 'public, max-age=31536000, immutable'
      }
    })
  }
  const shown = await env.ASSETS.fetch(new Request(new URL(fallback, request.url)))
  const out = new Response(shown.body, shown)
  out.headers.set('Cache-Control', 'public, max-age=3600')
  return out
}
