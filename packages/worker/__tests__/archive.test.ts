import { describe, expect, test } from 'bun:test'
import {
  archiveKey,
  archiveRooms,
  type ArchiveBucket,
  type ArchivedRoom,
  type RoomDump
} from '@kithtown/worker/kith/rooms'

const NOW = Date.parse('2026-12-15T03:00:00Z')

function bucket(): ArchiveBucket & { files: Map<string, string> } {
  const files = new Map<string, string>()
  return {
    files,
    async put(key, value) {
      files.set(key, value)
    }
  }
}

const full: RoomDump = { format: 1, schema: 1, tables: { seats: [{ member: 'ash', candles: 3 }] } }
const empty: RoomDump = { format: 1, schema: 1, tables: { seats: [] } }

describe('archiveRooms', () => {
  test('writes each room with storage, counts the empty ones and keeps a manifest', async () => {
    const archive = bucket()
    const rooms: ArchivedRoom[] = [
      { kind: 'table', name: 'lantern' },
      { kind: 'table', name: 'quiet' }
    ]
    const manifest = await archiveRooms({
      archive,
      rooms,
      now: NOW,
      dump: async room => (room.name === 'quiet' ? empty : full)
    })
    expect(manifest).toMatchObject({ written: 1, empty: 1, failed: [] })
    expect(archive.files.has('rooms/2026-12-15/table/lantern.json')).toBe(true)
    expect(archive.files.has('rooms/2026-12-15/table/quiet.json')).toBe(false)
    expect(JSON.parse(archive.files.get('rooms/2026-12-15/manifest.json') ?? '{}').written).toBe(1)
  })

  test('backs up the rest when one room fails, then throws', async () => {
    const archive = bucket()
    const rooms = Array.from({ length: 9 }, (_, i) => ({ kind: 'table', name: `t${i}` }))
    const run = archiveRooms({
      archive,
      rooms,
      now: NOW,
      atOnce: 3,
      dump: async room => {
        if (room.name === 't4') throw new Error('room asleep')
        return full
      }
    })
    await expect(run).rejects.toThrow('1 room(s) failed (table/t4)')
    const manifest = JSON.parse(archive.files.get('rooms/2026-12-15/manifest.json') ?? '{}')
    expect(manifest.written).toBe(8)
    expect(manifest.failed).toEqual([{ kind: 'table', name: 't4' }])
  })

  test('a name with a slash cannot reach another folder', () => {
    expect(archiveKey('2026-12-15', { kind: 'table', name: '../x' })).toBe(
      'rooms/2026-12-15/table/..%2Fx.json'
    )
  })
})
