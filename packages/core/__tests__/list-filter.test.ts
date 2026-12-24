import { expect, test } from 'bun:test'
import { hasPicked, holdsWords, readListFilter, writeListFilter } from '../src/list-filter'

const CHIPS = new Map([['tier', new Set(['1', '2'])]])

test('a filter reads from its address and writes back, and keeps what is not its own', () => {
  const filter = readListFilter('?q=bow&tier=2&tier=9&view=grid', CHIPS)
  expect(filter).toEqual({ q: 'bow', picked: new Map([['tier', new Set(['2'])]]) })
  expect(writeListFilter('?view=grid&tier=1', CHIPS.keys(), filter)).toBe('?view=grid&q=bow&tier=2')
  expect(writeListFilter('?q=x', CHIPS.keys(), { q: ' ', picked: new Map() })).toBe('')
})

test('a row needs one value of every group with a chip pressed', () => {
  const picked = new Map([
    ['tier', new Set(['1', '2'])],
    ['kind', new Set<string>()]
  ])
  expect(hasPicked(['tier:2'], picked)).toBe(true)
  expect(hasPicked(['tier:3'], picked)).toBe(false)
})

test('hyphens, apostrophes and case don’t matter to a typed word', () => {
  expect(holdsWords('A two-handed axe', 'Axe', 'Two handed')).toBe(true)
  expect(holdsWords('A bow', 'Longbow', 'long bow')).toBe(true)
  expect(holdsWords('Wren\u2019s lamp', 'Lamp', "wren's")).toBe(true)
  expect(holdsWords('A bow', 'Longbow', 'axe')).toBe(false)
  expect(holdsWords('A bow', 'Longbow', '  ')).toBe(true)
})
