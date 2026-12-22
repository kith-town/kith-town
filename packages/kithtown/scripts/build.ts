// Builds `kithtown`, the whole Kith Framework in one install, out of the
// @kithtown/* packages beside it. Each block's export becomes a subpath here
// (`@kithtown/ui/button` is `kithtown/ui/button`; `@kithtown/core` is `kithtown`,
// and its subpaths `kithtown/core/<name>`). What a block keeps under ./kith is Kith.town's
// own, and every block's lands in one opt-in area (`@kithtown/ui/kith/campaign` is
// `kithtown/kith/ui/campaign`; `@kithtown/worker/kith` is `kithtown/kith/worker`),
// whose module re-exports the block's, so a site that also installs a block
// directly still gets one copy of it. Files a block serves as they are (.astro,
// .css, .json) are copied, with an Astro wrapper's `../dist/x.js` pointed at the
// block's own `x` export.
//
//   bun scripts/build.ts           # write dist/ and files/; fail if package.json's exports are stale
//   bun scripts/build.ts --exports # also rewrite package.json's exports and dependencies
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

type Target = string | { readonly import: { readonly types: string; readonly default: string } }
type Exports = Record<string, Target>

interface Block {
  readonly name: string
  readonly area: string
  readonly dir: string
  readonly version: string
  readonly exports: Exports
  readonly peerDependencies?: Readonly<Record<string, string>>
}

const ROOT = join(import.meta.dir, '..')
const PACKAGES = join(ROOT, '..')
const writeExports = process.argv.includes('--exports')

async function readBlocks(): Promise<Block[]> {
  const blocks: Block[] = []
  for (const entry of readdirSync(PACKAGES, { withFileTypes: true })) {
    const file = join(PACKAGES, entry.name, 'package.json')
    if (!(entry.isDirectory() && existsSync(file))) continue
    const pkg = (await Bun.file(file).json()) as Omit<Block, 'area' | 'dir'> & { private?: boolean }
    if (pkg.private || !pkg.name.startsWith('@kithtown/')) continue
    blocks.push({
      ...pkg,
      area: pkg.name.slice('@kithtown/'.length),
      dir: join(PACKAGES, entry.name)
    })
  }
  return blocks.sort((a, b) => a.area.localeCompare(b.area))
}

/** `kithtown`'s subpath for a block's export key. */
function subpathOf(block: Block, key: string): string {
  if (key === './kith' || key.startsWith('./kith/'))
    return `./kith/${block.area}${key.slice('./kith'.length)}`
  // Core is the root; its own subpaths sit under ./core (`@kithtown/core/privacy`
  // is `kithtown/core/privacy`), where no block's area can land.
  if (block.area === 'core') return key === '.' ? '.' : `./core/${key.slice(2)}`
  return key === '.' ? `./${block.area}` : `./${block.area}/${key.slice(2)}`
}

/** The block's specifier for an export key: `@kithtown/ui/button`. */
function specifierOf(block: Block, key: string): string {
  return key === '.' ? block.name : `${block.name}/${key.slice(2)}`
}

/** Whether a declaration file exports a default, ignoring comments (a JSDoc example may show one). */
const hasDefault = (dts: string): boolean =>
  /\bexport default\b|\bas default\b/.test(
    dts.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  )

/** An Astro wrapper imports its block's build as `../dist/x.js` (`../../dist/kith/x.js`); point it at the block's export. */
function rewriteAstro(block: Block, source: string, file: string): string {
  return source.replace(
    /(['"])(?:\.\.\/)+dist\/([\w/.-]+)\.js\1/g,
    (_match, quote: string, path: string) => {
      const key = Object.entries(block.exports).find(
        ([, target]) => typeof target !== 'string' && target.import.default === `./dist/${path}.js`
      )?.[0]
      if (key === undefined)
        throw new Error(`${file}: ../dist/${path}.js is not one of ${block.name}'s exports`)
      return `${quote}${specifierOf(block, key)}${quote}`
    }
  )
}

const blocks = await readBlocks()
rmSync(join(ROOT, 'dist'), { recursive: true, force: true })
rmSync(join(ROOT, 'files'), { recursive: true, force: true })

const exports: Record<string, Target> = {}
for (const block of blocks) {
  for (const [key, target] of Object.entries(block.exports)) {
    if (key === './package.json') continue
    const subpath = subpathOf(block, key)
    if (typeof target === 'string') {
      // Served as is: copy it under files/<area>/.
      const to = `./files/${block.area}/${target.slice(2)}`
      mkdirSync(dirname(join(ROOT, to)), { recursive: true })
      if (target.endsWith('.astro')) {
        const source = await Bun.file(join(block.dir, target)).text()
        await Bun.write(
          join(ROOT, to),
          rewriteAstro(block, source, `${block.name}/${target.slice(2)}`)
        )
      } else {
        cpSync(join(block.dir, target), join(ROOT, to))
        // What a stylesheet loads from beside it (a font, and its licence) goes along, folder and all.
        if (target.endsWith('.css')) {
          const css = await Bun.file(join(block.dir, target)).text()
          for (const [, folder] of css.matchAll(/url\(['"]?\.\/([\w-]+)\//g))
            cpSync(
              join(block.dir, dirname(target), folder as string),
              join(ROOT, dirname(to), folder as string),
              { recursive: true }
            )
        }
      }
      exports[subpath] = to
      continue
    }
    const dts = join(block.dir, target.import.types)
    if (!existsSync(dts))
      throw new Error(`${block.name}: ${target.import.types} is missing; build the blocks first`)
    const specifier = specifierOf(block, key)
    const base = subpath === '.' ? 'index' : `${subpath.slice(2)}/index`
    const lines = [`export * from '${specifier}'`]
    if (hasDefault(await Bun.file(dts).text())) lines.push(`export { default } from '${specifier}'`)
    const body = `${lines.join('\n')}\n`
    await Bun.write(join(ROOT, 'dist', `${base}.js`), body)
    await Bun.write(join(ROOT, 'dist', `${base}.d.ts`), body)
    exports[subpath] = { import: { types: `./dist/${base}.d.ts`, default: `./dist/${base}.js` } }
  }
}
exports['./package.json'] = './package.json'

const pkgFile = join(ROOT, 'package.json')
const pkg = (await Bun.file(pkgFile).json()) as Record<string, unknown>
// `workspace:^` publishes as `^<version>`, so a site that also installs a block on
// its own resolves both to one copy.
const dependencies = Object.fromEntries(blocks.map(block => [block.name, 'workspace:^']))
// A peer two blocks share must satisfy both: semver reads `^7.4.0 >=5` as both
// ranges. That only holds for plain comparator sets, so an `||` or hyphen range
// shared by two blocks stops the build rather than being merged wrongly.
const peers: Record<string, string> = {}
for (const block of blocks) {
  for (const [name, range] of Object.entries(block.peerDependencies ?? {})) {
    const known = peers[name]
    if (known === undefined || known === range) {
      peers[name] = range
      continue
    }
    if (/\|\|| - /.test(`${known} ${range}`)) {
      throw new Error(
        `${block.name}: peer ${name}@${range} cannot be merged with ${known}; write one range for both`
      )
    }
    peers[name] = [...new Set([...known.split(' '), ...range.split(' ')])].join(' ')
  }
}
const peerDependencies = Object.fromEntries(
  Object.entries(peers).sort(([a], [b]) => a.localeCompare(b))
)
const peerDependenciesMeta = Object.fromEntries(
  Object.keys(peerDependencies).map(name => [name, { optional: true }])
)
const wanted = { exports, dependencies, peerDependencies, peerDependenciesMeta }

if (writeExports) {
  writeFileSync(pkgFile, `${JSON.stringify({ ...pkg, ...wanted }, null, 2)}\n`)
  process.stdout.write(
    `kithtown: wrote ${Object.keys(exports).length} exports from ${blocks.length} blocks\n`
  )
} else {
  for (const [field, value] of Object.entries(wanted)) {
    if (JSON.stringify(pkg[field]) !== JSON.stringify(value)) {
      console.error(
        `kithtown: package.json's ${field} is out of step with the blocks. Run: bun --filter kithtown exports`
      )
      process.exit(1)
    }
  }
  process.stdout.write(
    `kithtown: ${Object.keys(exports).length} exports from ${blocks.length} blocks\n`
  )
}
