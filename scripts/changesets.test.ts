import { expect, test } from 'bun:test'
import { bumpOf, inTheWay } from './changesets'

test('a changeset bumps what its front matter names, and nothing else', () => {
  expect(bumpOf('---\n"kithtown": major\n---\n\nGone.\n', 'kithtown')).toBe('major')
  expect(bumpOf("---\n'kithtown': minor\n---\n\n'kithtown': major\n", 'kithtown')).toBe('minor')
  expect(bumpOf('---\n"create-kithtown": major\n---\n\nGone.\n', 'kithtown')).toBeUndefined()
  expect(bumpOf('---\n---\n', 'kithtown')).toBeUndefined()
})

test('a month has one breaking version, and the next month is open again', () => {
  const times = {
    modified: '2027-01-20T00:00:00.000Z',
    '9.0.0': '2026-12-31T19:23:53.492Z',
    '10.0.0': '2027-01-01T06:45:34.990Z',
    '10.1.0': '2027-02-02T00:00:00.000Z'
  }
  const january = new Date('2027-01-31T23:00:00Z')
  const february = new Date('2027-02-01T00:00:00Z')
  expect(inTheWay(times, january, '10.3.0', true)).toBe('10.0.0')
  expect(inTheWay(times, january, '11.0.0', false)).toBe('10.0.0')
  expect(inTheWay(times, february, '10.3.0', true)).toBeUndefined()
  expect(inTheWay(times, february, '11.0.0', false)).toBeUndefined()
  // The version that came out is not in its own way, and one on its way out is in another's.
  expect(inTheWay(times, january, '10.0.0', false)).toBeUndefined()
  expect(inTheWay(times, february, '11.0.0', true)).toBe('11.0.0')
})
