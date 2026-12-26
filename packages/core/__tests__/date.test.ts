import { describe, expect, test } from 'bun:test'
import { localDay, longDay, readerDay, zoneLabel } from '../src/index'

describe('longDay', () => {
  test('writes the day, the month in words and the year', () => {
    expect(longDay('2026-12-02')).toBe('December 2, 2026')
  })

  test('refuses what is not a day', () => {
    expect(() => longDay('2026-13-40')).toThrow('Not a YYYY-MM-DD day')
    expect(() => longDay('22/12/2026')).toThrow('Not a YYYY-MM-DD day')
  })
})

test('readerDay writes the day in the order its reader does', () => {
  expect(readerDay('2026-12-02', 'en-US')).toBe('December 2, 2026')
  expect(readerDay('2026-12-02', 'en-GB')).toBe('2 December 2026')
  expect(() => readerDay('22/12/2026')).toThrow('Not a YYYY-MM-DD day')
})

test('a time zone is its city, with its offset on that day', () => {
  const winter = new Date('2026-12-24T12:00:00Z')
  const summer = new Date('2026-07-24T12:00:00Z')
  expect(zoneLabel('America/New_York', winter)).toBe('New York (GMT-5)')
  expect(zoneLabel('America/New_York', summer)).toBe('New York (GMT-4)')
  expect(zoneLabel('Asia/Kolkata', winter)).toBe('Kolkata (GMT+5:30)')
  expect(zoneLabel('UTC', winter)).toBe('UTC')
  expect(zoneLabel('Moon/Tranquility', winter)).toBe('Tranquility')
  // A browser may still give a city's older name.
  expect(zoneLabel('Asia/Calcutta', winter)).toBe('Kolkata (GMT+5:30)')
  // Two of the same name in different states keep the state.
  expect(zoneLabel('America/Indiana/Knox', winter)).toBe('Knox, Indiana (GMT-6)')
})

test('localDay is the day where the person is', () => {
  expect(localDay(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05')
})
