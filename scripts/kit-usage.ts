#!/usr/bin/env bun
/**
 * Which kit pieces nothing uses: every `kithtown` subpath and every
 * `kithtown/ui` element, against the sites built on the kit. A piece ships
 * with its first use; one that still has none is a candidate to drop.
 *
 *   bun scripts/kit-usage.ts                 # sites cloned shallow from GitHub (all public)
 *   bun scripts/kit-usage.ts ../duality-town # these checkouts instead
 *   bun scripts/kit-usage.ts --json          # the unused lists as JSON
 *
 * Kith (`apps/kith`) counts as a site; dev.kith.town, which shows pieces by
 * design, does not. A UI element is used through any of its
 * entries (`ui/<el>`, `ui/react/<el>`, `ui/astro/<el>`) or its tag (`<st-<el>`)
 * in a site's own source. Kith.town's own pieces are the same two kinds under
 * `kith/`. A subpath another kit package imports is in use too: dropping it
 * would break that package.
 *
 * It also lists the exports nothing imports: every value (types are left out) a
 * non-UI subpath exports that no site, dev.kith.town, starter template or other
 * kit package imports by name. Export only what one of them imports. An export
 * the kit's own tests need is marked `@internal` where it is declared, and a
 * schema constant (`…_SQL`) is one a site copies into its migrations; neither is
 * listed.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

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
const SOURCE = /\.(?:ts|tsx|mts|js|jsx|mjs|astro|vue|svelte|html|css|jsonc|tmpl)$/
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
    .filter(f => f.endsWith('.ts') && !['index.ts', 'ssr.ts'].includes(f))
    .map(f => f.slice(0, -3))
    .map(el => ({
      name: area === '' ? `ui/${el}` : `kith/ui/${el}`,
      needles: [
        ...roots.flatMap(root =>
          ['', 'react/', 'astro/'].flatMap(framework => [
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
      needles: importPaths(sub).flatMap(path => [`${path}'`, `${path}"`])
    }))
}

/** The pieces no source names. */
export function unusedPieces(pieces: readonly Piece[], sources: readonly string[]): string[] {
  return pieces
    .filter(p => !sources.some(text => p.needles.some(n => text.includes(n))))
    .map(p => p.name)
}

/** One value a subpath exports, and the import paths that reach it. */
export interface NamedExport {
  /** `worker/usage`, as in `kithtown/worker/usage`. */
  subpath: string
  name: string
}

/** Every value name a TypeScript entry file exports, following `export * from './x'`. */
export function exportedValues(file: string): string[] {
  const code = readFileSync(file, 'utf8')
  const names = new Bun.Transpiler({ loader: file.endsWith('x') ? 'tsx' : 'ts' }).scan(code).exports
  const nested = [...code.matchAll(/^export \* from '(\.[^']+)'/gm)].flatMap(m => {
    const base = join(dirname(file), m[1] ?? '')
    const target = [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts')].find(existsSync)
    return target ? exportedValues(target) : []
  })
  return [...new Set([...names, ...nested])].filter(
    name => name !== 'default' && !/(?:_SQL|Sql)$/.test(name) && !isInternal(code, name)
  )
}

/** Whether `name`'s declaration in `code` has `@internal` in its doc comment. */
function isInternal(code: string, name: string): boolean {
  const at = code.search(
    new RegExp(`^export (?:async )?(?:const|function|class) ${name.replaceAll('$', '\\$')}\\b`, 'm')
  )
  const doc = code.slice(0, Math.max(at, 0)).trimEnd()
  return doc.endsWith('*/') && doc.slice(doc.lastIndexOf('/**')).includes('@internal')
}

/**
 * The import paths of a `kithtown` subpath: the framework's name and the block's own. `kithtown`
 * itself is `core`.
 */
const importPaths = (subpath: string): string[] => [
  ...(subpath === 'core' ? ['kithtown'] : []),
  `kithtown/${subpath}`,
  `@kithtown/${subpath.replace(/^kith\/(\w+)/, '$1/kith')}`
]

/**
 * The names each kit path is imported for in `sources`. A path reached another way (a namespace
 * or dynamic import, a mock) keeps the texts that do, since any name in one may be the use.
 */
export function importedNames(
  sources: readonly string[]
): Map<string, { names: Set<string>; loose: string[] }> {
  const out = new Map<string, { names: Set<string>; loose: string[] }>()
  for (const text of sources) {
    const named = new Map<string, number>()
    const entry = (path: string): { names: Set<string>; loose: string[] } => {
      const found = out.get(path) ?? { names: new Set<string>(), loose: [] }
      out.set(path, found)
      return found
    }
    for (const m of text.matchAll(
      /\b(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"](kithtown|@?kithtown\/[^'"]+)['"]/g
    )) {
      const path = m[2] ?? ''
      named.set(path, (named.get(path) ?? 0) + 1)
      for (const part of (m[1] ?? '').replace(/\/\/.*$/gm, '').split(',')) {
        const name = part
          .trim()
          .replace(/^type\s+/, '')
          .split(/\s+as\s+/)[0]
        if (name) entry(path).names.add(name)
      }
    }
    const mentions = new Map<string, number>()
    for (const m of text.matchAll(/['"](kithtown|@?kithtown\/[^'"\s]+)['"]/g)) {
      mentions.set(m[1] ?? '', (mentions.get(m[1] ?? '') ?? 0) + 1)
    }
    for (const [path, count] of mentions) {
      if (count > (named.get(path) ?? 0)) entry(path).loose.push(text)
    }
  }
  return out
}

/** The exports no source imports, as `worker/usage: name`. */
export function unusedExports(
  exports: readonly NamedExport[],
  sources: readonly string[]
): string[] {
  const imported = importedNames(sources)
  const blockOf = (subpath: string): string => subpath.replace(/^kith\//, '').split('/')[0] ?? ''
  return exports
    .filter(({ subpath, name }) => {
      // `kithtown/bot` and `kithtown/bot/relay` may both export a name: either's use is a use.
      const paths = exports
        .filter(e => e.name === name && blockOf(e.subpath) === blockOf(subpath))
        .flatMap(e => importPaths(e.subpath))
      const word = new RegExp(`(?<![\\w$])${name.replaceAll('$', '\\$')}(?![\\w$])`)
      return !paths.some(path => {
        const uses = imported.get(path)
        return uses?.names.has(name) || uses?.loose.some(text => word.test(text))
      })
    })
    .map(({ subpath, name }) => `${subpath}: ${name}`)
}

/**
 * Every value the non-UI blocks in `packages` export, by the `kithtown` subpath it is under.
 * Read from source, so nothing needs building.
 */
export function kitExports(packages: string): NamedExport[] {
  return readdirSync(packages)
    .filter(block => !['kithtown', 'ui', 'create-kithtown'].includes(block))
    .flatMap(block => {
      const manifest = join(packages, block, 'package.json')
      if (!existsSync(manifest)) return []
      const { exports } = JSON.parse(readFileSync(manifest, 'utf8')) as {
        exports: Record<string, string | { import?: { default?: string } }>
      }
      return Object.entries(exports).flatMap(([key, target]) => {
        const built = typeof target === 'string' ? undefined : target.import?.default
        if (!built) return []
        const base = join(packages, block, built.replace('./dist/', 'src/').replace(/\.js$/, ''))
        const entry = [`${base}.ts`, `${base}.tsx`].find(existsSync)
        if (!entry) return []
        const sub = key.slice(2)
        const subpath = /^kith(\/|$)/.test(sub)
          ? `kith/${block}${sub.slice(4)}`
          : [block, sub].filter(Boolean).join('/')
        return exportedValues(entry).map(name => ({ subpath, name }))
      })
    })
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
    const exported = kitExports(join(ROOT, 'packages'))
    const exports = unusedExports(exported, [
      ...sources,
      ...[
        'apps/site',
        'packages/create-kithtown/template',
        'packages/create-kithtown/template-kith'
      ].flatMap(dir => readSources(join(ROOT, dir))),
      ...readKitSources(join(ROOT, 'packages'))
    ])
    if (asJson) {
      console.log(
        JSON.stringify({
          pieces: pieces.length,
          unused,
          exports: { total: exported.length, unused: exports },
          skipped
        })
      )
      return
    }
    console.log(`${unused.length} of ${pieces.length} kit pieces have no use in any site:\n`)
    for (const name of unused) console.log(`- \`${name}\``)
    console.log(`\n${exports.length} of ${exported.length} exports have no importer:\n`)
    for (const name of exports) console.log(`- \`${name}\``)
    if (skipped.length > 0) console.log(`\nLeft out (could not clone): ${skipped.join(', ')}`)
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true })
  }
}

if (import.meta.main) main()
