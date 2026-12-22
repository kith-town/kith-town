/**
 * The nightly backup of every room: each room's dump (`dumpRoom`) as one JSON
 * file in a private R2 bucket, under `rooms/<day>/<kind>/<name>.json`, with a
 * `manifest.json` beside them. Durable Objects keep 30 days of their own
 * recovery; these outlast it, and a site's restore loads one into its room
 * again with `loadRoom`.
 *
 * The site says which rooms exist (its database knows) and how to reach one
 * (its Durable Object namespaces): the kit only walks them, a few at a time,
 * and never lets one room's failure stop the others.
 */

import { reportError } from '../../errors/server'
import type { RoomDump } from './dump'
import { isEmptyDump } from './dump'

/** The slice of an R2 binding the backup uses. */
export interface ArchiveBucket {
  put(
    key: string,
    value: string,
    options: { httpMetadata: { contentType: string } }
  ): Promise<unknown>
}

/** One room to back up: its kind (the site's word, `table`, `game`) and its name. */
export interface ArchivedRoom {
  kind: string
  name: string
}

/** What one run wrote, kept beside the dumps as `manifest.json`. */
export interface ArchiveManifest {
  takenAt: string
  written: number
  /** Rooms with nothing stored: no file is written for them. */
  empty: number
  /** Each room that failed; its error went to Workers Issues (`reportError`). */
  failed: ArchivedRoom[]
}

export interface ArchiveOptions {
  archive: ArchiveBucket
  rooms: readonly ArchivedRoom[]
  /** The room's dump, through its Durable Object. */
  dump: (room: ArchivedRoom) => Promise<RoomDump>
  /** The run's clock, in milliseconds: it names the day the files go under. */
  now: number
  /** Rooms dumped at once (default 6): enough to finish quickly, few enough to stay polite. */
  atOnce?: number | undefined
}

/** The UTC day a run at `now` files its dumps under. */
export const archiveDay = (now: number): string => new Date(now).toISOString().slice(0, 10)

/** Where one room's dump for `day` is kept. */
export const archiveKey = (day: string, room: ArchivedRoom): string =>
  `rooms/${day}/${encodeURIComponent(room.kind)}/${encodeURIComponent(room.name)}.json`

const JSON_FILE = { httpMetadata: { contentType: 'application/json' } }

/**
 * Dump every room into the archive. A room that fails is listed in the
 * manifest and the others still run; the run then throws, so a scheduled run
 * reaches Workers Issues, as does each room's own error.
 */
export async function archiveRooms(options: ArchiveOptions): Promise<ArchiveManifest> {
  const day = archiveDay(options.now)
  const queue = [...options.rooms]
  const manifest: ArchiveManifest = {
    takenAt: new Date(options.now).toISOString(),
    written: 0,
    empty: 0,
    failed: []
  }
  const next = async (): Promise<void> => {
    const room = queue.shift()
    if (room === undefined) return
    try {
      const dump = await options.dump(room)
      if (isEmptyDump(dump)) manifest.empty++
      else {
        await options.archive.put(archiveKey(day, room), JSON.stringify(dump), JSON_FILE)
        manifest.written++
      }
    } catch (error) {
      reportError(error, { where: 'room.archive', kind: room.kind, name: room.name })
      manifest.failed.push({ kind: room.kind, name: room.name })
    }
    await next()
  }
  await Promise.all(Array.from({ length: Math.max(1, options.atOnce ?? 6) }, next))
  await options.archive.put(`rooms/${day}/manifest.json`, JSON.stringify(manifest), JSON_FILE)
  if (manifest.failed.length > 0) {
    const names = manifest.failed.map(room => `${room.kind}/${room.name}`).join(', ')
    throw new Error(`room archive: ${manifest.failed.length} room(s) failed (${names})`)
  }
  return manifest
}
