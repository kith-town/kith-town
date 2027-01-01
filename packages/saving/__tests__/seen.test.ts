import { afterAll, beforeEach, expect, it } from 'bun:test'
import { sawGmEdits, unseenGmEdits } from '../src/seen'

const DAY = 24 * 60 * 60_000
const NOW = 100 * DAY
const KEY = 'example.gm-edits'

const real = globalThis.localStorage
beforeEach(() => {
  const kept = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value)
    }
  })
})
afterAll(() => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: real })
})

it('an edit is news until it is seen, for each item apart', () => {
  const edits = [{ ts: NOW - DAY }, { ts: NOW - 2 * DAY }]
  expect(unseenGmEdits(KEY, 'a', edits, NOW)).toEqual(edits)
  sawGmEdits(KEY, 'a', edits)
  expect(unseenGmEdits(KEY, 'a', edits, NOW)).toEqual([])
  expect(unseenGmEdits(KEY, 'b', edits, NOW)).toEqual(edits)
  expect(unseenGmEdits(KEY, 'a', [{ ts: NOW }, ...edits], NOW)).toEqual([{ ts: NOW }])
})

it('with nothing kept here, an old edit is no news', () => {
  expect(unseenGmEdits(KEY, 'a', [{ ts: NOW - 40 * DAY }], NOW)).toEqual([])
  localStorage.setItem(KEY, 'not json')
  expect(unseenGmEdits(KEY, 'a', [{ ts: NOW }], NOW)).toHaveLength(1)
})
