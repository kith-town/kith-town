import { describe, expect, it } from 'vitest'

const sources = import.meta.glob('../web/src/**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>

describe('the look', () => {
  // The sizes, spaces and corners themselves are the `kith-scale` gate's (gates.config.ts).
  it('leaves text sizes and gaps to the stylesheet', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50)
    const inline = Object.entries(sources)
      .filter(([, source]) => /style=\{\{[^}]*(fontSize|[gG]ap:)/.test(source))
      .map(([path]) => path.replace('../web/src/', ''))
    expect(inline).toEqual([])
  })
})
