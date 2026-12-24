/**
 * Player pictures in R2 (a character's portrait, a mech's photo): the parts of
 * an upload route and a serving route every site repeats. The site keeps its
 * own path, sign-in check and refusal words; the kit decides what a picture
 * may be, names it, serves it and cleans up after it.
 *
 *   - `readPhoto(request)` → the upload, or `null` when it is not an image the
 *     site takes: the declared type must be WebP, JPEG or PNG, the size under
 *     the ceiling, and the first bytes must be that type, so nothing else is
 *     ever served as an image.
 *   - `newPhotoKey(photo)` → a UUID and the type's extension. A key is never
 *     reused, so a new picture is a new address and any cache may keep it.
 *   - `servePhoto(bucket, key)` → the file, cached for a year, or `null`.
 *   - `dropPhotos(...)` → deletes the keys nothing holds any more and that the
 *     same person uploaded.
 */

import { reportError } from '../errors/server'

/** The types a picture may be, each with the extension its key takes. */
const PHOTO_TYPES: Readonly<Record<string, string>> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png'
}

/** A key `newPhotoKey` mints: a UUID and its type's extension, nothing a path could escape with. */
export const PHOTO_KEY: RegExp = /^[0-9a-f-]{36}\.(?:webp|jpg|png)$/

/** A file whose address is never reused: any cache may keep it for a year. */
const IMMUTABLE = 'public, max-age=31536000, immutable'

/** The slice of an R2 binding uploads and serving use, so tests can stand in for it. */
export interface PhotoBucket {
  put(
    key: string,
    value: ArrayBuffer,
    options: { httpMetadata: { contentType: string }; customMetadata: Record<string, string> }
  ): Promise<unknown>
  get(key: string): Promise<{
    body: ReadableStream
    httpMetadata?: { contentType?: string } | undefined
    httpEtag: string
  } | null>
}

/** The bucket with the calls clean-up needs too. */
export interface PhotoStore extends PhotoBucket {
  head(key: string): Promise<{ customMetadata?: Record<string, string> | undefined } | null>
  delete(key: string): Promise<unknown>
}

/** An upload that passed: its type, its key's extension and its bytes. */
export interface Photo {
  type: string
  extension: string
  file: ArrayBuffer
}

/** Whether the file's first bytes are the type it claims. */
export function looksLike(type: string, file: ArrayBuffer): boolean {
  const b = new Uint8Array(file.slice(0, 12))
  const ascii = (from: number, to: number): string => String.fromCharCode(...b.slice(from, to))
  if (type === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
  if (type === 'image/png') return b[0] === 0x89 && ascii(1, 4) === 'PNG'
  if (type === 'image/webp') return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP'
  return false
}

/**
 * The request's body as a picture, or `null` when it is not one the site
 * takes. Too large by its header is refused before the body is read.
 */
export async function readPhoto(request: Request, maxBytes: number): Promise<Photo | null> {
  const type = (request.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? ''
  const extension = PHOTO_TYPES[type]
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (extension === undefined || !(declared <= maxBytes)) return null
  const file = await readCapped(request, maxBytes)
  if (file === null || file.byteLength === 0 || !looksLike(type, file)) return null
  return { type, extension, file }
}

/**
 * The body, or `null` once it passes `maxBytes`: read as a stream, so a body
 * sent without a `content-length` (chunked) is never held whole past the
 * ceiling.
 */
async function readCapped(request: Request, maxBytes: number): Promise<ArrayBuffer | null> {
  if (request.body === null) return new ArrayBuffer(0)
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  const read = async (size: number): Promise<number | null> => {
    const { done, value } = await reader.read()
    if (done) return size
    const next = size + value.byteLength
    if (next > maxBytes) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
    return read(next)
  }
  const size = await read(0)
  if (size === null) return null
  const file = new Uint8Array(new ArrayBuffer(size))
  chunks.reduce((at, chunk) => {
    file.set(chunk, at)
    return at + chunk.byteLength
  }, 0)
  return file.buffer
}

/** A fresh key for `photo`. */
export function newPhotoKey(
  photo: Pick<Photo, 'extension'>,
  uuid: () => string = () => crypto.randomUUID()
): string {
  return `${uuid()}.${photo.extension}`
}

/**
 * Store `photo` under `key`, marked with who uploaded it (`owner`, the
 * site's own account or Discord id), which `dropPhotos` checks before it
 * deletes anything.
 */
export async function putPhoto(
  bucket: PhotoBucket,
  key: string,
  photo: Photo,
  owner: string
): Promise<void> {
  await bucket.put(key, photo.file, {
    httpMetadata: { contentType: photo.type },
    customMetadata: { owner }
  })
}

/** The stored file as a response cached for a year, or `null` when there is none. */
export async function servePhoto(bucket: PhotoBucket, key: string): Promise<Response | null> {
  const object = await bucket.get(key)
  if (object === null) return null
  return new Response(object.body, {
    headers: {
      'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'cache-control': IMMUTABLE,
      'x-content-type-options': 'nosniff',
      etag: object.httpEtag
    }
  })
}

export interface DropPhotosOptions {
  bucket: PhotoStore | undefined
  /** Whose pictures these were: a file someone else uploaded is never deleted. */
  owner: string
  keys: readonly string[]
  /** Whether anything of the owner's still names `key`. */
  held: (key: string) => Promise<boolean>
  /**
   * The metadata fields that may name the uploader. `putPhoto` writes
   * `owner`; a site with older files written under another name lists it too.
   */
  ownerFields?: readonly string[] | undefined
  /** Which keys may be dropped at all (default `PHOTO_KEY`). */
  isKey?: ((key: string) => boolean) | undefined
}

/**
 * Deletes each of `keys` that nothing still holds and that `owner` uploaded.
 * A failure is reported and swallowed: a file left behind costs a little
 * storage, and must never fail the save that let it go.
 */
export async function dropPhotos(options: DropPhotosOptions): Promise<void> {
  const { bucket, owner } = options
  if (bucket === undefined) return
  const isKey = options.isKey ?? ((key: string): boolean => PHOTO_KEY.test(key))
  const fields = options.ownerFields ?? ['owner']
  for (const key of new Set(options.keys)) {
    if (!isKey(key)) continue
    try {
      if (await options.held(key)) continue
      const file = await bucket.head(key)
      const meta = file?.customMetadata ?? {}
      if (!fields.some(field => meta[field] === owner)) continue
      await bucket.delete(key)
    } catch (error) {
      // Left for a later save to try again; reported so a broken bucket is seen.
      reportError(error, { step: 'photo-cleanup' })
    }
  }
}
