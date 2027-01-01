import { expect, it } from 'bun:test'
import { entityLog, takenBack } from '../src/history'
import type { Op } from '../src/op'

const op = (id: string, at: number, more: Partial<Op> = {}): Op => ({
  id,
  unitId: 'ship',
  baseSeq: 0,
  at,
  kind: 'hand',
  source: 'sheet',
  patch: { hull: 3, updatedAt: at },
  author: 'ana',
  state: 'applied',
  seq: 1,
  before: { hull: 9 },
  ...more
})

it('lists each field an edit moved, newest first, without the declined', () => {
  const rows = entityLog([
    op('a', 1),
    op('b', 2, { patch: {}, unset: ['name'], before: { name: 'Gull' } }),
    op('c', 3, { state: 'declined' }),
    op('d', 4, { state: 'proposed', before: null })
  ])
  expect(rows.map(({ _id, before, after }) => [_id, before, after])).toEqual([
    ['d:hull', null, 3],
    ['b:name', 'Gull', null],
    ['a:hull', 9, 3]
  ])
  expect(entityLog([op('a', 1), op('b', 2)], 1).map(row => row._id)).toEqual(['b:hull'])
})

const back = (before: unknown, after: unknown, now: unknown) =>
  takenBack([{ field: 'it', before, after }], { it: now }).it

it('takes back only what an edit moved in a list, each thing to its place', () => {
  expect(back(['rope', 'lamp', 'map'], ['rope', 'map'], ['map', 'flag'])).toEqual([
    'lamp',
    'map',
    'flag'
  ])
  expect(back(undefined, ['rope'], ['rope', 'rope'])).toEqual(['rope'])
  const crew = [{ id: 'a', job: 'cook' }]
  expect(back(crew, [{ id: 'a', job: 'mate' }], [{ id: 'a', job: 'mate' }, { id: 'b' }])).toEqual([
    { id: 'a', job: 'cook' },
    { id: 'b' }
  ])
  // Altered, and gone since: left gone.
  expect(back(crew, [{ id: 'a', job: 'mate' }], [])).toEqual([])
})

it('takes back only the keys an edit moved in a record, and a value to what it was', () => {
  expect(back({ bow: 1 }, { bow: 2, stern: 1 }, { bow: 2, stern: 1, keel: 4 })).toEqual({
    bow: 1,
    keel: 4
  })
  expect(back(undefined, { bow: 2 }, { bow: 2 })).toBeUndefined()
  expect(back(9, 3, 1)).toBe(9)
  expect(back(undefined, 3, 3)).toBeUndefined()
})

it('keeps what came after a change beside it, and puts nothing back twice', () => {
  const al = { id: 'a', job: 'cook', name: 'Al' }
  const mate = { ...al, job: 'mate' }
  expect(back([al], [mate], [{ ...mate, name: 'Bo' }])).toEqual([{ ...al, name: 'Bo' }])
  expect(back([al], [], [mate])).toEqual([mate])
  // Carried things go by their name.
  const rope = (qty: number) => ({ name: 'rope', qty })
  expect(back([rope(2)], [rope(3)], [rope(4)])).toEqual([rope(2)])
  // Only moved about: back in their order, with what came since where it is.
  expect(back(['a', 'b'], ['b', 'a'], ['b', 'flag', 'a'])).toEqual(['a', 'flag', 'b'])
  // A record that was there, empty, stays.
  expect(back({}, { bow: 2 }, { bow: 2 })).toEqual({})
})
