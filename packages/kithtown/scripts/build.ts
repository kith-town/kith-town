// Builds `kithtown`, the whole Kith Framework in one install, out of the
// @kithtown/* packages beside it, which npm never has on their own. Each block's build
// is copied to dist/<block>/, and each of its exports becomes a subpath here
// (`@kithtown/ui/button` is `kithtown/ui/button`; `@kithtown/core` is `kithtown`,
// and its subpaths `kithtown/core/<name>`). What a block keeps under ./kith is Kith.town's
// own, and every block's lands in one opt-in area (`@kithtown/ui/kith/campaign` is
// `kithtown/kith/ui/campaign`; `@kithtown/worker/kith` is `kithtown/kith/worker`).
// A block that imports another reads its copy here, so there is one of each. Files a
// block serves as they are (.astro, .css, .json) go to files/, with an Astro wrapper's
// `../dist/x.js` pointed at `kithtown`'s own subpath.
//
//   bun scripts/build.ts           # write dist/ and files/; fail if package.json's exports are stale
//   bun scripts/build.ts --exports # also rewrite package.json's exports and dependencies
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

type Target = string | { readonly import: { readonly types: string; readonly default: string } }
type Exports = Record<string, Target>

interface Block {
  readonly name: string
  readonly area: string
  readonly dir: string
  readonly version: string
  readonly exports: Exports
  readonly dependencies?: Readonly<Record<string, string>>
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
    const pkg = (await Bun.file(file).json()) as Omit<Block, 'area' | 'dir'>
    if (!pkg.name.startsWith('@kithtown/')) continue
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

/** A block's copied build here: its `./dist/x.js` is `dist/<area>/x.js`. */
const copied = (block: Block, file: string): string =>
  `./dist/${block.area}/${file.slice('./dist/'.length)}`

/** Every import of another block in a copied build, pointed at that block's own copy. */
function relink(source: string, from: string): string {
  return source.replace(
    /(\bfrom\s*|\bimport\s*\(?\s*)(['"])@kithtown\/([\w-]+)((?:\/[\w./-]+)?)\2/g,
    (_match, before: string, quote: string, area: string, key: string) => {
      const target = blocks.find(block => block.area === area)?.exports[key ? `.${key}` : '.']
      if (target === undefined || typeof target === 'string')
        throw new Error(`${from}: @kithtown/${area}${key} is no module of that block's`)
      const to = join('dist', area, target.import.default.slice('./dist/'.length))
      const path = relative(dirname(from), to)
      return `${before}${quote}${path.startsWith('.') ? path : `./${path}`}${quote}`
    }
  )
}

/** An Astro wrapper imports its block's build as `../dist/x.js` (`../../dist/kith/x.js`); point it at that export's subpath here. */
function rewriteAstro(block: Block, source: string, file: string): string {
  return source.replace(
    /(['"])(?:\.\.\/)+dist\/([\w/.-]+)\.js\1/g,
    (_match, quote: string, path: string) => {
      const key = Object.entries(block.exports).find(
        ([, target]) => typeof target !== 'string' && target.import.default === `./dist/${path}.js`
      )?.[0]
      if (key === undefined)
        throw new Error(`${file}: ../dist/${path}.js is not one of ${block.name}'s exports`)
      return `${quote}kithtown${subpathOf(block, key).slice(1)}${quote}`
    }
  )
}

const blocks = await readBlocks()
rmSync(join(ROOT, 'dist'), { recursive: true, force: true })
rmSync(join(ROOT, 'files'), { recursive: true, force: true })

const exports: Record<string, Target> = {}
for (const block of blocks) {
  const built = join(block.dir, 'dist')
  if (!existsSync(built)) throw new Error(`${block.name} is not built; build the blocks first`)
  for (const file of new Bun.Glob('**/*.{js,d.ts}').scanSync(built)) {
    const to = join('dist', block.area, file)
    await Bun.write(join(ROOT, to), relink(await Bun.file(join(built, file)).text(), to))
  }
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
    const { types, default: module } = target.import
    exports[subpath] = { import: { types: copied(block, types), default: copied(block, module) } }
  }
}
exports['./package.json'] = './package.json'

const pkgFile = join(ROOT, 'package.json')
const pkg = (await Bun.file(pkgFile).json()) as Record<string, unknown>
// The blocks are in the tarball, so what they need from npm is this package's to depend on. They
// stay devDependencies, which is how Bun knows to build them first.
const devDependencies = Object.fromEntries(blocks.map(block => [block.name, 'workspace:*']))
const needed: Record<string, string> = {}
for (const block of blocks) {
  for (const [name, range] of Object.entries(block.dependencies ?? {})) {
    if (name.startsWith('@kithtown/')) continue
    if (needed[name] !== undefined && needed[name] !== range)
      throw new Error(`${block.name}: ${name}@${range}, but another block wants ${needed[name]}`)
    needed[name] = range
  }
}
const dependencies = Object.fromEntries(
  Object.entries(needed).sort(([a], [b]) => a.localeCompare(b))
)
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
const wanted = {
  exports,
  dependencies,
  devDependencies,
  peerDependencies,
  peerDependenciesMeta
}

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
