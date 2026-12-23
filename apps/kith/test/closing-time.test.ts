import { describe, expect, it } from 'vitest'
import { closingTime } from '../src/polls/open.ts'

const HOUR = 3600
const closes = (...hours: number[]) =>
  closingTime(
    0,
    72 * HOUR,
    hours.map(at => ({ startsAt: at * HOUR }))
  ) / HOUR

describe('when a date poll stops taking answers', () => {
  it('is after its window while every evening is well off', () => {
    expect(closes(120, 200)).toBe(72)
  })
  it('is a day before the first evening when that is sooner', () => {
    expect(closes(60, 200)).toBe(36)
  })
  it('leaves a day to answer about later evenings when one is nearly here', () => {
    expect(closes(1, 300)).toBe(24)
  })
  it('is halfway to an evening that is nearly here alone', () => {
    expect(closes(4)).toBe(2)
  })
  it('leaves days already gone out of it', () => {
    expect(closes(-48, 60)).toBe(36)
    expect(closes(-48)).toBe(72)
  })
})
