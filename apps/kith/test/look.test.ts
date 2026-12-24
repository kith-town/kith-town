import { describe, expect, it } from 'vitest'

const sources = import.meta.glob('../web/src/**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>

const [styles = ''] = Object.values(
  import.meta.glob('../web/src/styles.css', { query: '?raw', import: 'default', eager: true })
) as string[]

/** The space scale, and the hairlines under it that line a mark up with its text. */
const SPACES = [0, 1, 2, 3, 4, 8, 12, 16, 24, 32, 48]

/** Where a number is measured off something else on the page, not chosen: what it clears or lines up with. */
const MEASURED = [
  '.account-menu', // its button's own inset
  '.empty', // the picture beside the words
  '.halves-back', // a tall target in a short line
  'select:not([part], [multiple], [size])', // the arrow
  '.check + .hint', // the box above it
  '.front-words', // centred on the screen
  'body:has(st-stop-sign) .halves:not(.whole) .halves-side' // the stop sign
]
/** The showcase's words are set over a picture, and clear its caption and its buttons. */
const OVER_ART = /^\.show-slide/

/** Each declaration of `property`, as `selector { declaration }`, with the comments taken out. */
function declarations(property: string): { selector: string; value: string; line: string }[] {
  const css = styles.replace(/\/\*[\s\S]*?\*\//g, '')
  return [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].flatMap(([, before = '', body = '']) => {
    const selector = before.trim().replace(/\s+/g, ' ')
    return body
      .split(';')
      .map(line => line.trim())
      .filter(line => new RegExp(`^(?:${property})\\s*:`).test(line))
      .map(line => ({
        selector,
        value: line.slice(line.indexOf(':') + 1).trim(),
        line: `${selector} { ${line} }`
      }))
  })
}

describe('the look', () => {
  it('sets text in the six sizes, but for the headlines over art', () => {
    const sizes = declarations('font-size|font')
    expect(sizes.length).toBeGreaterThan(50)
    const own = sizes.filter(
      ({ value }) =>
        value !== 'inherit' && !/var\(--text-(meta|ui|title|date|page|display)\)/.test(value)
    )
    expect(own.filter(({ value }) => !value.startsWith('clamp(')).map(({ line }) => line)).toEqual(
      []
    )
    expect(own).toHaveLength(4)
  })

  it('spaces things on the scale', () => {
    const spaces = declarations('(?:row-|column-)?gap|(?:margin|padding)[a-z-]*')
    expect(spaces.length).toBeGreaterThan(200)
    const off = spaces.filter(
      ({ selector, value }) =>
        !MEASURED.includes(selector) &&
        !OVER_ART.test(selector) &&
        [...value.matchAll(/(\d*\.?\d+)px/g)].some(([, px]) => !SPACES.includes(Number(px)))
    )
    expect(off.map(({ line }) => line)).toEqual([])
  })

  it('rounds corners two ways, but for a bar’s own ends', () => {
    const own = declarations('border-radius').filter(
      ({ value }) => !/^(var\(--radius(-lg)?\)|0|inherit|50%|99px|3px|4px)( |$)/.test(value)
    )
    expect(own.map(({ line }) => line)).toEqual([])
  })

  it('leaves text sizes and gaps to the stylesheet', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50)
    const inline = Object.entries(sources)
      .filter(([, source]) => /style=\{\{[^}]*(fontSize|[gG]ap:)/.test(source))
      .map(([path]) => path.replace('../web/src/', ''))
    expect(inline).toEqual([])
  })
})
