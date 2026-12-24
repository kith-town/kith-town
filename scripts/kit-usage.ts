#!/usr/bin/env bun
/**
 * Which kit pieces nothing uses: every `kithtown` subpath and every
 * `kithtown/ui` element, against the sites built on the kit. A piece ships
 * with its first use; one that still has none is a candidate to drop.
 *
 *   bun scripts/kit-usage.ts                 # sites cloned shallow from GitHub (all public)
 *   bun scripts/kit-usage.ts ../duality-town # these checkouts instead
 *   bun scripts/kit-usage.ts --json          # the unused list as JSON
 *
 * Kith (`apps/kith`) counts as a site; dev.kith.town and the Storybook, which
 * show every piece by design, do not. A UI element is used through any of its
 * entries (`ui/<el>`, `ui/react/<el>`, `ui/vue/<el>`, `ui/astro/<el>`) or its
 * tag (`<st-<el>`) in a site's own source. Kith.town's own pieces are the same
 * two kinds under `kith/`. A subpath another kit package imports is in use too:
 * dropping it would break that package.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = join(import.meta.dir, '..')

/** The sites on the kit, outside this repository. */
export const SITES: readonly string[] = [
  'kith-town/SalvageUnion-io',
  'kith-town/duality-town',
  'kith-town/scoundrel-town',
  'kith-town/vellum',
  'RANDSUM/randsum'
]

/** What a site's use of the kit is written in; `biome.jsonc` extends `kithtown/gates/biome`. */
const SOURCE = /\.(?:ts|tsx|mts|js|jsx|mjs|astro|vue|svelte|html|css|jsonc)$/
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.astro',
  '.wrangler',
  'coverage',
  'generated'
])

/** A kit piece: what it is called in the report, and the strings that mean a site uses it. */
export interface Piece {
  name: string
  needles: string[]
}

/**
 * The UI elements: one per module in `packages/ui/src` (or, with `area` `kith`, in
 * `packages/ui/src/kith`), but the server render and the index.
 */
export function uiPieces(files: readonly string[], area: 'kith' | '' = ''): Piece[] {
  // Each element's import, under the framework's name and the block's own.
  const roots = area === '' ? ['kithtown/ui'] : ['kithtown/kith/ui', '@kithtown/ui/kith']
  return files
    .filter(f => f.endsWith('.ts') && !['index.ts', 'ssr.ts', 'svelte.ts'].includes(f))
    .map(f => f.slice(0, -3))
    .map(el => ({
      name: area === '' ? `ui/${el}` : `kith/ui/${el}`,
      needles: [
        ...roots.flatMap(root =>
          ['', 'react/', 'vue/', 'astro/'].flatMap(framework => [
            `${root}/${framework}${el}'`,
            `${root}/${framework}${el}"`
          ])
        ),
        `<st-${el} `,
        `<st-${el}>`,
        `<st-${el}\n`,
        `'st-${el}'`,
        `"st-${el}"`
      ]
    }))
}

/**
 * Every other subpath of `kithtown` (`./worker/usage`), by its import from
 * either name (`kithtown/worker/usage`, `@kithtown/worker/usage`; Kith.town's
 * own `kithtown/kith/worker/rooms`, `@kithtown/worker/kith/rooms`). UI subpaths
 * are left to {@link uiPieces}; `./package.json` and assets are not pieces.
 */
export function subpathPieces(exportKeys: readonly string[]): Piece[] {
  return exportKeys
    .filter(
      k =>
        k !== '.' &&
        k !== './package.json' &&
        !/^\.\/(kith\/)?ui\//.test(k) &&
        !/\.(json|css|astro)$/.test(k)
    )
    .map(k => k.slice(2))
    .map(sub => ({
      name: sub,
      needles: [`kithtown/${sub}`, `@kithtown/${sub.replace(/^kith\/(\w+)/, '$1/kith')}`].flatMap(
        path => [`${path}'`, `${path}"`]
      )
    }))
}

/** The pieces no source names. */
export function unusedPieces(pieces: readonly Piece[], sources: readonly string[]): string[] {
  return pieces
    .filter(p => !sources.some(text => p.needles.some(n => text.includes(n))))
    .map(p => p.name)
}

/** Every source file's text under `dir`. */
export function readSources(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string): void => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(join(d, entry.name))
      } else if (SOURCE.test(entry.name) && statSync(join(d, entry.name)).size < 2_000_000) {
        out.push(readFileSync(join(d, entry.name), 'utf8'))
      }
    }
  }
  walk(dir)
  return out
}

/** Every kit package's own source, but `kithtown`'s, which re-exports every piece. */
export function readKitSources(packages: string): string[] {
  return readdirSync(packages)
    .filter(name => name !== 'kithtown')
    .map(name => join(packages, name, 'src'))
    .filter(existsSync)
    .flatMap(readSources)
}

function main(): void {
  const args = process.argv.slice(2)
  const asJson = args.includes('--json')
  let dirs = args.filter(a => !a.startsWith('--')).map(a => resolve(a))
  let scratch: string | null = null
  const skipped: string[] = []
  try {
    if (dirs.length === 0) {
      const into = mkdtempSync(join(tmpdir(), 'kit-usage-'))
      scratch = into
      dirs = SITES.flatMap(repo => {
        const dir = join(into, repo.replace('/', '__'))
        try {
          execFileSync('git', [
            'clone',
            '--quiet',
            '--depth=1',
            `https://github.com/${repo}.git`,
            dir
          ])
          return [dir]
        } catch {
          // One site out of reach must not hide the rest: the report names it.
          skipped.push(repo)
          return []
        }
      })
      if (dirs.length === 0) throw new Error('kit-usage: no site could be cloned')
    }
    const sources = [...dirs, join(ROOT, 'apps/kith')].filter(existsSync).flatMap(readSources)
    const exportKeys = Object.keys(
      (
        JSON.parse(readFileSync(join(ROOT, 'packages/kithtown/package.json'), 'utf8')) as {
          exports: object
        }
      ).exports
    )
    const subpaths = subpathPieces(exportKeys)
    const elements = [
      ...uiPieces(readdirSync(join(ROOT, 'packages/ui/src'))),
      ...uiPieces(readdirSync(join(ROOT, 'packages/ui/src/kith')), 'kith')
    ]
    const pieces = [...subpaths, ...elements]
    const unused = [
      ...unusedPieces(subpaths, [...sources, ...readKitSources(join(ROOT, 'packages'))]),
      ...unusedPieces(elements, sources)
    ]
    if (asJson) {
      console.log(JSON.stringify({ pieces: pieces.length, unused, skipped }))
      return
    }
    console.log(`${unused.length} of ${pieces.length} kit pieces have no use in any site:\n`)
    for (const name of unused) console.log(`- \`${name}\``)
    if (skipped.length > 0) console.log(`\nLeft out (could not clone): ${skipped.join(', ')}`)
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true })
  }
}

if (import.meta.main) main()
