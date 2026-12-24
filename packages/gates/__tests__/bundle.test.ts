import { builtTotals } from '../src/bundle'
import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bundleSize, type CheckContext } from '../src/index'

function built(files: Record<string, number>): string {
  const root = mkdtempSync(join(tmpdir(), 'gates-bundle-'))
  mkdirSync(join(root, 'dist/_astro'), { recursive: true })
  for (const [name, size] of Object.entries(files))
    writeFileSync(join(root, 'dist/_astro', name), 'x'.repeat(size))
  return root
}

const run = async (root: string, budget: Parameters<typeof bundleSize>[0]) => {
  const lines: string[] = []
  const context: CheckContext = {
    root,
    log: line => lines.push(line),
    error: line => lines.push(line)
  }
  return { code: await bundleSize(budget).run?.(context), lines }
}

describe('bundleSize', () => {
  test("totals the build's .js chunks", () => {
    const root = built({ 'a.js': 100, 'b.js': 300, 'site.css': 5000 })
    expect(builtTotals(join(root, 'dist/_astro'))).toEqual({
      count: 2,
      bytes: 400,
      names: ['a.js', 'b.js'],
      largest: 300
    })
    expect(builtTotals(join(root, 'nope'))).toBeNull()
  })

  test('passes within the budget and fails over it', async () => {
    const root = built({ 'a.js': 100, 'Map.js': 3000 })
    expect((await run(root, { profiles: ['full'], maxBytes: 4096 })).code).toBe(0)
    const over = await run(root, { profiles: ['full'], maxLargest: 1024, forbidden: ['Map'] })
    expect(over.code).toBe(1)
    expect(over.lines).toEqual([
      'bundle-size: 2 problem(s):',
      '  a 3 KB chunk, over the 1 KB budget for one',
      '  loads Map.js, which it must never load'
    ])
  })

  test('passes a build with no client JavaScript', async () => {
    const root = built({ 'site.css': 10 })
    expect(await run(root, { profiles: ['full'], maxBytes: 1 })).toEqual({
      code: 0,
      lines: ['bundle-size: no chunks in dist/_astro']
    })
  })

  test('fails when there is no build to read', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gates-bundle-'))
    expect((await run(root, { profiles: ['full'] })).lines).toEqual([
      'bundle-size: no dist/_astro: build the site first'
    ])
  })
})
