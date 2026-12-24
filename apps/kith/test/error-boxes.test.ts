import { describe, expect, it } from 'vitest'

const sources = import.meta.glob('../web/src/**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>
// The boxes' own file, and the stop sign's banner, which is a sign and no error.
const ALLOWED = ['components/Notice.tsx', 'components/CampaignStop.tsx']

/** An error drawn by hand is one a screen reader may never hear, and one with no way to try again. */
describe('error boxes', () => {
  it('are all Failed or Unloaded', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50)
    const byHand = Object.entries(sources)
      .filter(([, source]) => /notice error/.test(source))
      .map(([path]) => path.replace('../web/src/', ''))
      .filter(path => !ALLOWED.includes(path))
    expect(byHand).toEqual([])
  })
})
