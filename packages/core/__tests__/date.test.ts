import { describe, expect, test } from 'bun:test'
import { longDay, zoneLabel } from '../src/index'

describe('longDay', () => {
  test('writes the day, the month in words and the year', () => {
    expect(longDay('2026-12-02')).toBe('2 December 2026')
  })

  test('refuses what is not a day', () => {
    expect(() => longDay('2026-13-40')).toThrow('Not a YYYY-MM-DD day')
    expect(() => longDay('22/12/2026')).toThrow('Not a YYYY-MM-DD day')
  })
})

test('a time zone is its city first, with its offset on that day', () => {
  const winter = new Date('2026-12-24T12:00:00Z')
  const summer = new Date('2026-07-24T12:00:00Z')
  expect(zoneLabel('America/New_York', winter)).toBe('New York, America (GMT-5)')
  expect(zoneLabel('America/New_York', summer)).toBe('New York, America (GMT-4)')
  expect(zoneLabel('Asia/Kolkata', winter)).toBe('Kolkata, Asia (GMT+5:30)')
  expect(zoneLabel('UTC', winter)).toBe('UTC')
  expect(zoneLabel('Moon/Tranquility', winter)).toBe('Tranquility, Moon')
})
