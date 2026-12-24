/** The rules every Kith Framework game site keeps, read from the layout's source. */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

const base = readFileSync(new URL('../src/layouts/Base.astro', import.meta.url), 'utf8')

describe('the site layout', () => {
  test('the top sections are Reference, Builder, Campaigns, in that order', () => {
    const at = ['Reference', 'Builder', 'Campaigns'].map(label => base.indexOf(`label: '${label}'`))
    expect(at.every(index => index > 0)).toBe(true)
    expect(at).toEqual([...at].sort((a, b) => a - b))
  })

  test('the page shell keeps the footer in the flow, never fixed', () => {
    expect(base).toContain("from 'kithtown/ui/astro/page'")
    expect(base).toContain('<Footer slot="footer"')
    expect(base).not.toMatch(/position:\s*(fixed|sticky)/)
  })
})
