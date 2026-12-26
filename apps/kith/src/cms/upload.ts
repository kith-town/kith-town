import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { bakeCuts, cutsImage } from './media-cuts.ts'

/** Other names browsers give the same types (Safari's `audio/x-m4a`), and what Kith stores them as. */
const ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'audio/mp3': 'audio/mpeg',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/vnd.wave': 'audio/wav',
  'audio/x-mp3': 'audio/mpeg',
  'audio/x-mpeg': 'audio/mpeg',
  'audio/vorbis': 'audio/ogg',
  'application/ogg': 'audio/ogg'
}

export class InvalidUpload extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidUpload'
  }
}

/** An upload's type as Kith stores it, or undefined when Kith doesn't keep it. */
export function uploadType(type: string): string | undefined {
  const canonical = ALIASES[type] ?? type
  return UPLOADS[canonical] ? canonical : undefined
}

/** What an upload may be, by its type, and the extension its key gets. */
const UPLOADS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav'
}
export const UPLOAD_TYPES = Object.keys(UPLOADS)
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024

/**
 * Keeps a file in the MEDIA bucket under a fresh key, so a copy at
 * `/media/<key>` never changes, and answers that path. Null when the bucket
 * isn't bound.
 */
export async function upload(
  env: Env,
  sent: string,
  body: ArrayBuffer,
  actor: PersonId,
  campaignId: string,
  /** Cut to a link card's and an app icon's sizes too, as an image a campaign's page wears. */
  cuts = true,
  action: 'campaign.media' | 'page.media' = 'campaign.media'
): Promise<string | null> {
  const type = uploadType(sent)
  if (!type) throw new InvalidUpload(`Kith.town keeps ${UPLOAD_TYPES.join(', ')}`)
  const ext = UPLOADS[type]!
  if (body.byteLength === 0) throw new InvalidUpload('That file is empty')
  if (body.byteLength > MAX_UPLOAD_BYTES) throw new InvalidUpload('That file is over 20 MB')
  if (!env.MEDIA) return null
  const key = `${crypto.randomUUID()}.${ext}`
  await env.MEDIA.put(key, body, {
    httpMetadata: { contentType: type, cacheControl: 'public, max-age=31536000, immutable' },
    customMetadata: { campaign: campaignId, by: actor }
  })
  if (cuts && cutsImage(type)) await bakeCuts(env, key, body)
  await db(env)
    .insert(schema.auditLog)
    .values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action,
      targetType: 'campaign',
      targetId: campaignId,
      // A wiki's picture may be a hidden page's, and the record is read by others than its GM.
      detail: {
        ...(action === 'page.media' ? {} : { key }),
        type,
        bytes: body.byteLength
      }
    })
  return `/media/${key}`
}
