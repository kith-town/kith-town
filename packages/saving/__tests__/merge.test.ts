import { expect, it } from 'bun:test'
import { clashesOf, merge3, valueAt, withValueAt } from '../src/merge'

const base = {
  name: 'Marlowe',
  notes: 'old',
  fear: 3,
  play: { hp: 1, used: ['a'], notes: '' },
  party: [
    { id: 'p1', name: 'Ana', level: 1 },
    { id: 'p2', name: 'Bo', level: 1 }
  ]
}

it('keeps each side’s change to a different field, at any depth', () => {
  const mine = { ...base, notes: 'new', play: { ...base.play, hp: 4 } }
  const theirs = { ...base, fear: 5, play: { ...base.play, notes: 'theirs' } }
  expect(merge3(base, mine, theirs)).toEqual({
    ...base,
    notes: 'new',
    fear: 5,
    play: { hp: 4, used: ['a'], notes: 'theirs' }
  })
})

it('takes mine where both changed the same thing', () => {
  expect(merge3(base, { ...base, fear: 4 }, { ...base, fear: 6 }).fear).toBe(4)
  const used = (list: string[]) => ({ ...base, play: { ...base.play, used: list } })
  expect(merge3(base, used(['a', 'b']), used(['c'])).play.used).toEqual(['a', 'b'])
})

it('merges a list entry by entry: edits, additions and removals from either side', () => {
  const [p1, p2] = base.party as [(typeof base.party)[0], (typeof base.party)[0]]
  const mine = { ...base, party: [{ ...p1, level: 2 }, p2, { id: 'm', name: 'Mine', level: 1 }] }
  const theirs = {
    ...base,
    party: [
      { ...p1, name: 'Anya' },
      { id: 't', name: 'New', level: 1 }
    ]
  }
  expect(merge3(base, mine, theirs).party).toEqual([
    { id: 'p1', name: 'Anya', level: 2 },
    { id: 't', name: 'New', level: 1 },
    { id: 'm', name: 'Mine', level: 1 }
  ])
})

it('keeps an entry both sides added once, and removed for good even when the other edited it', () => {
  const seat = { id: 'seat-x', name: 'Cy', level: 1 }
  const both = merge3(
    base,
    { ...base, party: [...base.party, seat] },
    { ...base, fear: 9, party: [...base.party, { ...seat, level: 2 }] }
  )
  expect(both.party.filter(p => p.id === 'seat-x')).toHaveLength(1)
  const gone = merge3(
    base,
    { ...base, party: base.party.map(p => ({ ...p, level: 3 })) },
    { ...base, party: base.party.slice(0, 1) }
  )
  expect(gone.party.map(p => p.id)).toEqual(['p1'])
})

it('keeps an order only one side changed', () => {
  const mine = { ...base, party: [...base.party].reverse() }
  expect(merge3(base, mine, { ...base, fear: 1 }).party.map(p => p.id)).toEqual(['p2', 'p1'])
})

it('keeps both edits of notes, line by line', () => {
  const base = 'The harbour.\nThe baron lies.\nRain.'
  const both = (mine: string, theirs: string) => merge3({ n: base }, { n: mine }, { n: theirs }).n
  expect(both(`Act 2.\n${base}`, `${base}\nThe ship burns.`)).toBe(
    `Act 2.\n${base}\nThe ship burns.`
  )
  // The other fixed the first line and added a last one; mine changed one in between.
  expect(
    both(
      'The harbour.\nThe baron tells the truth.\nRain.',
      'The old harbour.\nThe baron lies.\nRain.\nSnow.'
    )
  ).toBe('The old harbour.\nThe baron tells the truth.\nRain.\nSnow.')
  // Both changed the same line: mine, then theirs, whole.
  expect(
    both('The harbour.\nThe baron tells the truth.\nRain.', 'The harbour.\nThe baron flies.\nRain.')
  ).toBe('The harbour.\nThe baron tells the truth.\nThe baron flies.\nRain.')
  expect(both('The harbour.\nRain.', `${base}\nSnow.`)).toBe('The harbour.\nRain.\nSnow.')
  expect(merge3({ n: '' }, { n: 'mine\nhere' }, { n: 'theirs\nhere' }).n).toBe('mine\nhere\ntheirs')
  expect(merge3({ n: 'Ana' }, { n: 'Bo' }, { n: 'Cy' }).n).toBe('Bo')
})

it('takes a picture whole from one side', () => {
  const p = (kind: string, key?: string) => ({ portrait: { kind, ...(key ? { key } : {}) } })
  expect(merge3(p('upload', 'k1'), p('upload', 'k3'), p('local'))).toEqual(p('upload', 'k3'))
})

it('keeps what both devices added to lists named by slug, key or item', () => {
  const beast = (slug: string) => ({ slug, name: slug })
  expect(merge3({ l: [] }, { l: [beast('x')] }, { l: [beast('y')] }).l).toEqual([
    beast('y'),
    beast('x')
  ] as never)
  const item = (name: string, qty: number) => ({ name, note: '', qty })
  expect(
    merge3(
      { l: [item('Rope', 1)] },
      { l: [item('Rope', 1), item('Torch', 2)] },
      { l: [item('Rope', 3)] }
    ).l
  ).toEqual([item('Rope', 3), item('Torch', 2)])
})

it('says where both changed one value, and can put the other there', () => {
  const mine = { ...base, fear: 4, play: { ...base.play, hp: 2 } }
  const theirs = { ...base, fear: 6, party: base.party.map(p => ({ ...p, level: 2 })) }
  expect(clashesOf(base, mine, theirs)).toEqual([{ path: ['fear'], mine: 4, theirs: 6 }])
  const level = (n: number) => ({ ...base, party: [{ ...base.party[0], level: n }, base.party[1]] })
  const [clash] = clashesOf(base, level(2), level(3))
  expect(clash?.path).toEqual(['party', 'p1', 'level'])
  const merged = merge3(base, level(2), level(3)) as typeof base
  expect(valueAt(merged, ['party', 'p1', 'level'])).toBe(2)
  expect(withValueAt(merged, ['party', 'p1', 'level'], 3).party[0]?.level).toBe(3)
  expect(withValueAt(merged, ['party', 'gone', 'level'], 3)).toEqual(merged)
})

it('never takes a whole body for one value, even one with a field called kind', () => {
  const was = { kind: 'pc', hp: 1 }
  expect(clashesOf(was, { kind: 'npc', hp: 2 }, { kind: 'pc', hp: 5 })).toEqual([
    { path: ['hp'], mine: 2, theirs: 5 }
  ])
})
