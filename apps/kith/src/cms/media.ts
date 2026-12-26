import type { Env } from '../env.ts'

/** The files people upload (a hero, a crest, a sound, a wiki's picture), kept in the `MEDIA` R2 bucket. */

/** Types for a file stored without one, by its extension. */
const TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  webm: 'video/webm',
  pdf: 'application/pdf'
}

function rangeOf(
  range: { offset?: number; length?: number; suffix?: number },
  size: number
): { offset: number; length: number } {
  const offset = range.suffix !== undefined ? Math.max(size - range.suffix, 0) : (range.offset ?? 0)
  const length = range.suffix !== undefined ? size - offset : (range.length ?? size - offset)
  return { offset, length: Math.min(length, size - offset) }
}

/**
 * A file from the `MEDIA` bucket, honouring a Range request with a 206 (Safari
 * plays and seeks a game's sound only with one). Null when R2 lacks it.
 */
async function fromR2(env: Env, id: string, request?: Request): Promise<Response | null> {
  if (!env.MEDIA) return null
  const ranged = request?.headers.has('range') === true
  // R2 refuses a range it can't satisfy (past the end, several at once): the
  // whole file is the answer then, as it was before Range was honoured.
  const object = ranged
    ? await env.MEDIA.get(id, { range: request!.headers }).catch(() => env.MEDIA!.get(id))
    : await env.MEDIA.get(id)
  if (!object) return null
  const headers = new Headers()
  object.writeHttpMetadata(headers)
  if (!headers.has('content-type')) {
    const type = TYPES[id.slice(id.lastIndexOf('.') + 1).toLowerCase()]
    if (type) headers.set('content-type', type)
  }
  headers.set('etag', object.httpEtag)
  // A file is what its type says and nothing more: never sniffed into a page on Kith's origin.
  headers.set('x-content-type-options', 'nosniff')
  headers.set('accept-ranges', 'bytes')
  const range = object.range as { offset?: number; length?: number; suffix?: number } | undefined
  // A range that is the whole file (or one R2 widened to it) is a plain 200.
  const part = range ? rangeOf(range, object.size) : undefined
  if (ranged && part && part.length < object.size && part.length > 0) {
    const { offset, length } = part
    headers.set('content-range', `bytes ${offset}-${offset + length - 1}/${object.size}`)
    headers.set('content-length', String(length))
    return new Response(object.body, { status: 206, headers })
  }
  headers.set('content-length', String(object.size))
  return new Response(object.body, { headers })
}

/**
 * A media storage key: one path segment of dot-separated parts, as EmDash
 * writes them (`<ULID>.<ULID>.png`). No slash and no empty part, so never `..`.
 */
export const MEDIA_KEY = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/

/**
 * Uploaded media (a hero, a cover, a sound), read from the MEDIA bucket for the
 * `/media/:id` route. Media ids are fresh per upload, so a copy never changes.
 */
export async function media(env: Env, id: string, request?: Request): Promise<Response | null> {
  if (!MEDIA_KEY.test(id)) return null
  try {
    return await fromR2(env, id, request)
  } catch (error) {
    console.error('media: reading R2 failed', error)
    return null
  }
}
