import { CustomIdError } from '../src/custom-id'
import { describe, expect, test } from 'bun:test'
import { CUSTOM_ID_MAX, customIds } from '../src/index'

describe('customIds', () => {
  const ids = customIds({ namespace: 'gx', actions: ['roll', 'post'], retired: ['peek'] })

  test('round-trips a press, colons in the payload included', () => {
    const id = ids.make('roll', 'Trap Table|42|p')
    expect(id).toBe('gx:roll:Trap Table|42|p')
    expect(ids.parse('gx:post:a:b:c')).toEqual({ kind: 'press', action: 'post', payload: 'a:b:c' })
  })

  test('an id over Discord’s cap is null, never truncated', () => {
    expect(ids.make('roll', 'x'.repeat(CUSTOM_ID_MAX))).toBeNull()
    const fits = 'x'.repeat(CUSTOM_ID_MAX - 'gx:roll:'.length)
    expect(ids.make('roll', fits)?.length).toBe(CUSTOM_ID_MAX)
  })

  test('a retired or unknown action reads as retired, another bot’s id as foreign', () => {
    expect(ids.parse('gx:peek:anything')).toEqual({ kind: 'retired', action: 'peek' })
    expect(ids.parse('gx:gone')).toEqual({ kind: 'retired', action: 'gone' })
    expect(ids.parse('other:roll:x')).toEqual({ kind: 'foreign' })
    expect(ids.parse('gx:')).toEqual({ kind: 'foreign' })
  })

  test('without a namespace, ids are bare and only listed actions are ours', () => {
    const bare = customIds({ actions: ['show'], retired: ['peek'] })
    expect(bare.make('show', 'key')).toBe('show:key')
    expect(bare.parse('show:a:b')).toEqual({ kind: 'press', action: 'show', payload: 'a:b' })
    expect(bare.parse('r:game roll:x=1')).toEqual({ kind: 'foreign' })
    expect(bare.parse('peek:1')).toEqual({ kind: 'retired', action: 'peek' })
    expect(bare.parse('nope:1')).toEqual({ kind: 'foreign' })
    expect(bare.parse('')).toEqual({ kind: 'foreign' })
  })

  test('refuses names it could not parse back', () => {
    expect(() => customIds({ actions: ['r'] })).toThrow(CustomIdError)
    expect(() => customIds({ namespace: 'r', actions: ['roll'] })).toThrow(CustomIdError)
    expect(() => customIds({ actions: ['a:b'] })).toThrow(CustomIdError)
    expect(() => customIds({ actions: ['roll'], retired: ['roll'] })).toThrow(CustomIdError)
  })
})
