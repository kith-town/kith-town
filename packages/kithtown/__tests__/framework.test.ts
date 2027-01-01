import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

const ROOT = join(import.meta.dir, '..')
const PACKAGES = join(ROOT, '..')

interface Manifest {
  readonly name: string
  readonly exports: Record<string, string | { import: { types: string; default: string } }>
  readonly bin?: Record<string, string>
}

const read = async (dir: string): Promise<Manifest> =>
  (await Bun.file(join(dir, 'package.json')).json()) as Manifest
const kithtown = (await read(ROOT)) as Manifest & {
  readonly sideEffects: readonly string[]
  readonly dependencies: Readonly<Record<string, string>>
}
const blocks: Manifest[] = []
for (const entry of readdirSync(PACKAGES, { withFileTypes: true })) {
  if (!(entry.isDirectory() && existsSync(join(PACKAGES, entry.name, 'package.json')))) continue
  const pkg = await read(join(PACKAGES, entry.name))
  if (pkg.name.startsWith('@kithtown/')) blocks.push(pkg)
}

describe('kithtown', () => {
  test('carries every export of every block', () => {
    const missing: string[] = []
    for (const block of blocks) {
      const area = block.name.slice('@kithtown/'.length)
      for (const key of Object.keys(block.exports)) {
        if (key === './package.json') continue
        const kith = /^\.\/kith(\/.*)?$/.exec(key)
        const subpath = kith
          ? `./kith/${area}${kith[1] ?? ''}`
          : area === 'core'
            ? '.'
            : key === '.'
              ? `./${area}`
              : `./${area}/${key.slice(2)}`
        if (!(subpath in kithtown.exports))
          missing.push(`${block.name}${key.slice(1)} -> kithtown${subpath.slice(1)}`)
      }
    }
    expect(missing).toEqual([])
  })

  test('every export points at a built file', () => {
    const absent: string[] = []
    for (const [key, target] of Object.entries(kithtown.exports)) {
      const files =
        typeof target === 'string' ? [target] : [target.import.types, target.import.default]
      for (const file of files) if (!existsSync(join(ROOT, file))) absent.push(`${key}: ${file}`)
    }
    expect(absent).toEqual([])
  })

  // Importing an element is what defines it, so a bundler must never drop the bare import.
  test('every ui entry is marked as having side effects', () => {
    const kept = kithtown.sideEffects.map(glob => new Bun.Glob(glob))
    const dropped = Object.entries(kithtown.exports)
      .filter(([key]) => /^\.\/(kith\/)?ui\//.test(key))
      .map(([, target]) => (typeof target === 'string' ? target : target.import.default))
      .filter(file => /\.(js|css)$/.test(file) && !kept.some(glob => glob.match(file)))
    expect(dropped).toEqual([])
  })

  test('a stylesheet brings the files it loads from beside it', async () => {
    const loaded: string[] = []
    for (const target of Object.values(kithtown.exports)) {
      if (typeof target !== 'string' || !target.endsWith('.css')) continue
      const css = await Bun.file(join(ROOT, target)).text()
      for (const [, path] of css.matchAll(/url\(['"]?(\.\/[^'")]+)/g))
        loaded.push(join(ROOT, dirname(target), path as string))
    }
    expect(loaded.length).toBeGreaterThan(0)
    expect(loaded.filter(file => !existsSync(file))).toEqual([])
  })

  // The blocks are never on npm, so an import of one would not install.
  test('carries the blocks whole, and imports none of them by name', async () => {
    expect(Object.keys(kithtown.dependencies).filter(n => n.startsWith('@kithtown/'))).toEqual([])
    const outside: string[] = []
    for await (const file of new Bun.Glob('{dist,files}/**/*.{js,ts,astro,css}').scan(ROOT)) {
      const source = await Bun.file(join(ROOT, file)).text()
      if (/(\bfrom|\bimport|@import)\s*\(?\s*['"]@kithtown\//.test(source)) outside.push(file)
    }
    expect(outside).toEqual([])
  })

  test('a subpath has what the block has, from the one copy every other subpath reads', async () => {
    const [worker, auth] = await Promise.all([
      import('kithtown/worker/auth'),
      import('@kithtown/worker/auth')
    ])
    expect(Object.keys(worker).sort()).toEqual(Object.keys(auth).sort())
    // A refusal is known by the client's own error class, in the one copy of it.
    const { pressKithStop } = await import('kithtown/kith/worker')
    const error = { code: 'not_found', message: 'No.' }
    const no = { fetch: async () => Response.json({ error }, { status: 404 }) }
    await expect(pressKithStop(no, '100000000000000001', 'c1')).rejects.toMatchObject({
      status: 404,
      message: 'No.'
    })
    expect((await import('kithtown/astro')).default).toBeFunction()
  })

  test('Astro wrappers import a subpath, never a build beside them', async () => {
    const relative: string[] = []
    for (const target of Object.values(kithtown.exports)) {
      if (typeof target !== 'string' || !target.endsWith('.astro')) continue
      if (/['"]\.\.?\//.test(await Bun.file(join(ROOT, target)).text())) relative.push(target)
    }
    expect(relative).toEqual([])
  })

  test('runs the blocks’ command-line tools', async () => {
    const usage = Bun.spawnSync([process.execPath, join(ROOT, 'bin/kithtown.js')])
    expect(usage.exitCode).toBe(0)
    expect(usage.stderr.toString()).toContain('kithtown <gates|rules>')
    const unknown = Bun.spawnSync([process.execPath, join(ROOT, 'bin/kithtown.js'), 'nope'])
    expect(unknown.exitCode).toBe(1)
    const inherited = Bun.spawnSync([
      process.execPath,
      join(ROOT, 'bin/kithtown.js'),
      'constructor'
    ])
    expect(inherited.exitCode).toBe(1)
    for (const tool of ['gates', 'rules']) {
      const run = Bun.spawnSync([process.execPath, join(ROOT, 'bin/kithtown.js'), tool, '--help'])
      expect(`${run.stdout}${run.stderr}`).toContain(`kithtown-${tool}`)
    }
  })
})
