import { describe, expect, it } from 'vitest'
import { ticksDueAt } from '../src/cron/scheduled.ts'

describe('the clock', () => {
  it('drains jobs every minute and nothing else off the hour', () => {
    expect(ticksDueAt(new Date('2026-09-13T10:17:00Z'))).toEqual(['drain'])
  })

  it('materialises the horizon on the hour', () => {
    expect(ticksDueAt(new Date('2026-09-13T10:00:00Z'))).toEqual(['drain', 'horizon'])
  })

  it('ages out old counts once a day, at 04:00 UTC', () => {
    expect(ticksDueAt(new Date('2026-09-13T04:00:00Z'))).toEqual(['drain', 'horizon', 'prune'])
    expect(ticksDueAt(new Date('2026-09-13T05:00:00Z'))).toEqual(['drain', 'horizon'])
  })

  it('sweeps the game sites’ back-ported campaigns at a quarter to every hour', () => {
    expect(ticksDueAt(new Date('2026-09-13T05:45:00Z'))).toEqual(['drain', 'backports'])
  })

  it('sends waiting feedback at 23 past every hour', () => {
    expect(ticksDueAt(new Date('2026-09-13T05:23:00Z'))).toEqual(['drain', 'feedback'])
  })

  it('looks for the night’s database copies every hour from 14:07 UTC', () => {
    expect(ticksDueAt(new Date('2026-09-13T14:07:00Z'))).toEqual(['drain', 'copies'])
    expect(ticksDueAt(new Date('2026-09-13T13:07:00Z'))).toEqual(['drain'])
  })

  it('posts the week’s usage on Mondays, every hour from 14:12 UTC until it is up', () => {
    expect(ticksDueAt(new Date('2026-12-28T14:12:00Z'))).toEqual(['drain', 'usage'])
    expect(ticksDueAt(new Date('2026-12-28T13:12:00Z'))).toEqual(['drain'])
    expect(ticksDueAt(new Date('2026-12-29T14:12:00Z'))).toEqual(['drain'])
  })
})
