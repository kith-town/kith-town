import { shareSlug } from '../src/share'
import { describe, expect, test } from 'bun:test'
import {
  parseShareSegment,
  segmentNames,
  shareSegment,
  sharePath,
  visibilityOf
} from '@kithtown/core'

const ID = '0a1b2c3d-4e5f-4789-abcd-ef0123456789'

describe('visibility', () => {
  test('Public wins, then the group, then only the owner', () => {
    expect(visibilityOf({ isPublic: true, groupCanRead: false })).toBe('link')
    expect(visibilityOf({ isPublic: true, groupCanRead: true })).toBe('link')
    expect(visibilityOf({ isPublic: false, groupCanRead: true })).toBe('game')
    expect(visibilityOf({ isPublic: false, groupCanRead: false })).toBe('private')
  })
})

describe('a name as a share slug', () => {
  test('lowercase words joined by hyphens, accents and punctuation gone', () => {
    expect(shareSlug('Rook "Ironside" Vance')).toBe('rook-ironside-vance')
    expect(shareSlug('  Zoë’s  Tow-Rig! ')).toBe('zoes-tow-rig')
    expect(shareSlug('Salt & Iron')).toBe('salt-iron')
  })

  test('a long name stops at a word, never mid-word', () => {
    const slug = shareSlug('The Extremely Long Name Of A Very Old And Storied Crawler')
    expect(slug.length).toBeLessThanOrEqual(40)
    expect(slug).toBe('the-extremely-long-name-of-a-very-old')
  })

  test('a name with no letters or digits slugs to nothing', () => {
    expect(shareSlug('★ ★ ★')).toBe('')
  })
})

describe('the short segment', () => {
  test('the slug, then the first twelve hex digits of the id', () => {
    expect(shareSegment(ID, 'Rook Vance')).toBe('rook-vance-0a1b2c3d4e5f')
    expect(sharePath('pilot', ID, 'Rook Vance')).toBe('/p/pilot/rook-vance-0a1b2c3d4e5f')
    expect(sharePath('pilot', ID, 'Rook Vance', '/share')).toBe(
      '/share/pilot/rook-vance-0a1b2c3d4e5f'
    )
    expect(sharePath('pilot', ID, 'Rook Vance', '/share/')).toBe(
      '/share/pilot/rook-vance-0a1b2c3d4e5f'
    )
  })

  test('the bare short id with no name, or one that slugs to nothing', () => {
    expect(shareSegment(ID)).toBe('0a1b2c3d4e5f')
    expect(shareSegment(ID, '★')).toBe('0a1b2c3d4e5f')
  })

  test('an id that is not a UUID is its own segment, escaped in a path', () => {
    expect(shareSegment('pat-1', 'Tow Rig')).toBe('pat-1')
    expect(sharePath('pattern', 'a/b')).toBe('/p/pattern/a%2Fb')
  })
})

describe('reading a segment', () => {
  test('a short segment names the UUID prefix it began', () => {
    expect(parseShareSegment('rook-vance-0a1b2c3d4e5f')).toEqual({
      kind: 'prefix',
      prefix: '0a1b2c3d-4e5f'
    })
    expect(parseShareSegment('0A1B2C3D4E5F')).toEqual({ kind: 'prefix', prefix: '0a1b2c3d-4e5f' })
  })

  test('a full id is itself, though its last group is twelve hex digits', () => {
    expect(parseShareSegment(ID)).toEqual({ kind: 'id', id: ID })
  })

  test('anything else is taken whole', () => {
    expect(parseShareSegment('app-1')).toEqual({ kind: 'id', id: 'app-1' })
    expect(parseShareSegment('rook-0a1b2c3d4e5')).toEqual({ kind: 'id', id: 'rook-0a1b2c3d4e5' })
  })

  test('a segment names its own thing, by short id or whole', () => {
    expect(segmentNames('rook-vance-0a1b2c3d4e5f', ID)).toBe(true)
    expect(segmentNames('rook-vance-ffffffffffff', ID)).toBe(false)
    expect(segmentNames(ID, ID)).toBe(true)
    expect(segmentNames('app-1', 'app-1')).toBe(true)
    expect(segmentNames(ID.toUpperCase(), ID)).toBe(true)
    expect(segmentNames('APP-1', 'app-1')).toBe(false)
  })

  test('every segment it writes reads back to its id', () => {
    for (const name of ['Rook Vance', '', 'Kestrel MK-II']) {
      expect(segmentNames(shareSegment(ID, name), ID)).toBe(true)
    }
  })
})
