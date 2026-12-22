import { describe, expect, test } from 'bun:test'
import { longDay } from '../src/index'

describe('longDay', () => {
  test('writes the day, the month in words and the year', () => {
    expect(longDay('2026-12-02')).toBe('2 December 2026')
  })

  test('refuses what is not a day', () => {
    expect(() => longDay('2026-13-40')).toThrow('Not a YYYY-MM-DD day')
    expect(() => longDay('22/12/2026')).toThrow('Not a YYYY-MM-DD day')
  })
})
