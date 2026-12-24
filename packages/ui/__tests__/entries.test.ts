import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ENTRIES } from '../scripts/entries'
import pkg from '../package.json'

// Every file directly in src/, src/react/, and the same two under
// src/kith/ (Kith.town's own pieces, the opt-in area), is a public entry with its
// own subpath (lodash style); src/internal/ is not. There is no root entry.
const ROOT = join(import.meta.dir, '..')
const SRC = join(ROOT, 'src')
const entries = ['', 'react/', 'kith/', 'kith/react/']
  .flatMap(dir =>
    readdirSync(join(SRC, dir))
      .filter(file => file.endsWith('.ts'))
      .map(file => `${dir}${file.replace(/\.ts$/, '')}`)
  )
  .sort()

const elements = entries.filter(
  entry =>
    !/react\//.test(entry) && /\bdefine\('st-/.test(readFileSync(join(SRC, `${entry}.ts`), 'utf8'))
)

/** `kith/` for one of Kith.town's own entries, else nothing. */
const areaOf = (entry: string): 'kith/' | '' => (entry.startsWith('kith/') ? 'kith/' : '')

/** An element's wrapper: `react/box`, or `kith/react/campaign`. */
const wrapperOf = (framework: string, entry: string): string =>
  `${areaOf(entry)}${framework}/${entry.slice(areaOf(entry).length)}`

describe('entries', () => {
  test('every src file has its own subpath export', () => {
    const exported = Object.keys(pkg.exports)
      .filter(
        key =>
          !/^\.\/(kith\/)?astro\//.test(key) && !key.endsWith('.css') && key !== './package.json'
      )
      .map(key => key.slice(2))
      .sort()
    expect(exported).toEqual(entries)
  })

  test('every src file is a build entry', () => {
    const built = ENTRIES.map(entry => entry.replace(/^src\//, '').replace(/\.ts$/, '')).sort()
    expect(built).toEqual(entries)
  })

  // Lit first, then a wrapper for each framework: every element has a React
  // and an Astro component (Svelte needs only the types in svelte.ts).
  test('every element has React and Astro wrappers and Svelte types', () => {
    expect(elements.length).toBeGreaterThan(20)
    expect(elements.filter(entry => entries.includes(wrapperOf('react', entry)))).toEqual(elements)
    const astro = Object.keys(pkg.exports)
      .filter(key => /^\.\/(kith\/)?astro\//.test(key))
      .map(key => key.slice(2))
      .sort()
    expect(astro).toEqual(elements.map(entry => wrapperOf('astro', entry)).sort())
    for (const entry of elements) {
      const svelte = readFileSync(join(SRC, areaOf(entry), 'svelte.ts'), 'utf8')
      const tag = /define\('(st-[\w-]+)'/.exec(readFileSync(join(SRC, `${entry}.ts`), 'utf8'))?.[1]
      expect(svelte).toContain(`'${tag}':`)
    }
  })

  test('every element is server-rendered by its area’s ssr', () => {
    for (const entry of elements) {
      const area = areaOf(entry)
      const ssr = readFileSync(join(SRC, area, 'ssr.ts'), 'utf8')
      expect(ssr).toContain(`import './${entry.slice(area.length)}'`)
    }
  })

  // The kit never needs Kith.town: a site takes its pieces only by importing kith/ itself.
  test('nothing outside src/kith/ imports from it', () => {
    for (const entry of entries.filter(entry => areaOf(entry) === ''))
      expect({
        entry,
        kith: readFileSync(join(SRC, `${entry}.ts`), 'utf8').match(
          /(?:from|import) '[./]+kith\/.*'/g
        )
      }).toEqual({ entry, kith: null })
  })

  test('every export points at a file the package ships', () => {
    for (const target of Object.values(pkg.exports)) {
      const path = typeof target === 'string' ? target : target.import.default
      if (path.startsWith('./dist/') || path === './package.json') continue
      expect(pkg.files.some(dir => path.startsWith(`./${dir}/`) || path === `./${dir}`)).toBe(true)
    }
  })

  test('there is no root entry', () => {
    expect(Object.keys(pkg.exports)).not.toContain('.')
  })
})

describe('role tokens', () => {
  // Elements read only --st-* roles (through their private --_* copies), never a raw colour
  // outside the fallbacks in internal/styles.ts, so a site's theme reaches everything.
  test('no element hard-codes a colour', () => {
    for (const entry of elements) {
      const code = readFileSync(join(SRC, `${entry}.ts`), 'utf8')
      expect({ entry, colours: code.match(/#[0-9a-f]{3,8}\b/gi) ?? [] }).toEqual({
        entry,
        colours: []
      })
    }
  })

  test('the Sage theme sets every role the elements read', () => {
    const styles = readFileSync(join(SRC, 'internal', 'styles.ts'), 'utf8')
    const roles = new Set([...styles.matchAll(/var\((--st-[\w-]+)/g)].map(([, role]) => role ?? ''))
    const sage = readFileSync(join(ROOT, 'themes', 'sage.css'), 'utf8')
    const optional = new Set([
      '--st-text-sm',
      '--st-text-md',
      '--st-text-lg',
      '--st-text-xl',
      '--st-border-width',
      '--st-motion',
      '--st-tap',
      '--st-space-1',
      '--st-space-2',
      '--st-space-3',
      '--st-space-4',
      '--st-space-5',
      '--st-space-6',
      '--st-frame',
      '--st-gutter',
      // One ring and one red on every site: they follow light and dark by themselves.
      '--st-ring',
      '--st-ring-edge',
      '--st-danger',
      '--st-on-danger',
      '--st-danger-edge',
      '--st-button-case'
    ])
    for (const role of roles)
      if (!optional.has(role))
        expect({ role, set: sage.includes(`${role}:`) }).toEqual({ role, set: true })
  })
})
