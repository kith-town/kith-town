import { asc, eq } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'

/**
 * Every word a visitor reads (docs/CMS.md): the entries of a collection
 * (`games`, `characters`, `pages`, `links`), kept in D1's `words`
 * table, and the media they name, kept in the `MEDIA` R2 bucket. They came
 * from EmDash (kith-cms), which is retired; each entry keeps the shape EmDash
 * gave it, so src/cms/content.ts reads it as before.
 */

export interface CmsEntry {
  /** EmDash's id for an imported entry, else the slug. */
  id: string
  /** The entry's slug: for a game, its address in Kith. */
  slug: string
  data: Record<string, unknown>
  /** Unix seconds of the entry's last change. */
  updatedAt: number
}

/** How long an isolate keeps a collection before reading it again. */
export const CMS_TTL_MS = 30_000
/**
 * Finished reads only. A read under way belongs to its request: Workers cancels
 * it when that request ends, and another request waiting on it would hang.
 */
const cache = new Map<string, { at: number; entries: CmsEntry[] }>()
/** Counts the resets, so a read begun before a write is not kept after it. */
let resets = 0

/** Forget every cached collection: after a write, and in tests. */
export function resetCmsCache(): void {
  resets += 1
  cache.clear()
}

/**
 * Every entry of a collection, in its order. Never throws: a failed read is an
 * empty collection, and says so in the log.
 */
export async function published(
  env: Env,
  collection: string,
  now = Date.now()
): Promise<CmsEntry[]> {
  return (await read(env, collection, now)) ?? []
}

/** Whether a collection can be read now, for what would write from it: `published` answers a failed read with none. */
export const readable = async (env: Env, collection: string): Promise<boolean> =>
  (await read(env, collection, Date.now())) !== undefined

async function read(env: Env, collection: string, now: number): Promise<CmsEntry[] | undefined> {
  const hit = cache.get(collection)
  if (hit && now - hit.at < CMS_TTL_MS) return hit.entries
  const begun = resets
  try {
    const entries = await wordsOf(env, collection)
    if (begun === resets) cache.set(collection, { at: now, entries })
    return entries
  } catch (error) {
    // A failure is not kept: the next request tries again.
    console.error(`words: reading ${collection} failed`, error)
    return undefined
  }
}

async function wordsOf(env: Env, collection: string): Promise<CmsEntry[]> {
  const rows = await db(env)
    .select()
    .from(schema.words)
    .where(eq(schema.words.collection, collection))
    .orderBy(asc(schema.words.position), asc(schema.words.slug))
    .all()
  return rows.map(row => ({
    id: row.sourceId ?? row.slug,
    slug: row.slug,
    data: row.data,
    updatedAt: row.updatedAt
  }))
}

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
