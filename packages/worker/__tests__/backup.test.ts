import { describe, expect, test } from 'bun:test'
import { backupFileName, backupFormat, ImportError, parseBackupText } from '../src/backup'

const files = backupFormat({
  site: 'lantern.example',
  kinds: ['characters', 'campaigns'],
  version: 1,
  now: () => new Date('2026-12-07T10:00:00Z')
})

describe('backup files', () => {
  test('a file names its site, kind and version', () => {
    expect(
      files.backupOf('characters', [{ id: 'a' }], 'https://lantern.example/c.schema.json')
    ).toEqual({
      format: 'lantern.example/characters',
      version: 1,
      exportedAt: '2026-12-07T10:00:00.000Z',
      schema: 'https://lantern.example/c.schema.json',
      characters: [{ id: 'a' }]
    })
  })

  test('reads its entries back, or a bare entry or array', () => {
    const file = JSON.parse(JSON.stringify(files.backupOf('characters', [{ id: 'a' }])))
    expect(files.entriesOf(file, 'characters')).toEqual([{ id: 'a' }])
    expect(files.entriesOf([{ id: 'b' }], 'characters')).toEqual([{ id: 'b' }])
    expect(files.entriesOf({ id: 'c' }, 'characters')).toEqual([{ id: 'c' }])
  })

  test('refuses the wrong kind, another site, a newer version and an empty file, in words', () => {
    const campaigns = files.backupOf('campaigns', [])
    expect(() => files.entriesOf(campaigns, 'characters')).toThrow(
      'This is a campaigns file, not characters.'
    )
    expect(() => files.entriesOf({ format: 'other.example/characters' }, 'characters')).toThrow(
      'not a lantern.example characters backup'
    )
    expect(() =>
      files.entriesOf(
        { format: 'lantern.example/characters', version: 2, characters: [] },
        'characters'
      )
    ).toThrow('newer version')
    expect(() => files.entriesOf({ format: 'lantern.example/characters' }, 'characters')).toThrow(
      'lists no characters'
    )
    expect(() => files.entriesOf(7, 'characters')).toThrow(ImportError)
  })

  test('a PDF or broken text is refused as an ImportError', () => {
    expect(() => parseBackupText('%PDF-1.7')).toThrow('This is a PDF')
    expect(() => parseBackupText('{')).toThrow(ImportError)
    expect(parseBackupText('[1]')).toEqual([1])
    expect(parseBackupText('\uFEFF{"a":1}')).toEqual({ a: 1 })
  })

  test('an entry with its own format field is an entry; a bad version is refused', () => {
    expect(files.entriesOf({ id: 'x', format: 'compact' }, 'characters')).toEqual([
      { id: 'x', format: 'compact' }
    ])
    expect(() =>
      files.entriesOf(
        { format: 'lantern.example/characters', version: '2', characters: [] },
        'characters'
      )
    ).toThrow('no version')
  })

  test('file names', () => {
    const at = new Date(2026, 11, 7, 23, 30)
    expect(backupFileName('Wrén the Bold!', at)).toBe('wren-the-bold-2026-12-07.json')
    expect(backupFileName('***', at)).toBe('export-2026-12-07.json')
  })
})
