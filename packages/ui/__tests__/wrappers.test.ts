import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { memberCampaign } from '../src/kith/react/campaign-card'
import { ELEMENTS, staleWrappers } from '../scripts/wrappers'

test('the React, Vue, Astro and Svelte wrappers are written from elements.json (bun scripts/wrappers.ts)', async () => {
  expect(await staleWrappers()).toEqual([])
})

test('a wrapper passes on the helpers its element made for it', () => {
  expect(typeof memberCampaign).toBe('function')
})

test('Astro passes no property the element reads only as a property (attribute: false)', () => {
  for (const el of ELEMENTS) {
    const source = readFileSync(join(import.meta.dir, `../src/${el.module}.ts`), 'utf8')
    const propertyOnly = [...source.matchAll(/(\w+): \{ attribute: false \}/g)].map(
      ([, name]) => name
    )
    const astro = el.props.filter(prop => prop.astro !== false).map(prop => prop.name)
    expect(astro.filter(name => propertyOnly.includes(name))).toEqual([])
  }
})
