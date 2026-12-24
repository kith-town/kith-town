import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  exportedValues,
  kitExports,
  readKitSources,
  readSources,
  subpathPieces,
  uiPieces,
  unusedExports,
  unusedPieces
} from './kit-usage'

test('subpathPieces leaves out the root, package.json, assets and UI', () => {
  expect(
    subpathPieces([
      '.',
      './package.json',
      './worker/usage',
      './ui/button',
      './ui/frame.css',
      './client/openapi.json'
    ]).map(p => p.name)
  ).toEqual(['worker/usage'])
})

test('uiPieces is one per element module', () => {
  expect(
    uiPieces(['button.ts', 'index.ts', 'ssr.ts', 'svelte.ts', 'react', 'share.ts']).map(p => p.name)
  ).toEqual(['ui/button', 'ui/share'])
})

test('a piece is used through any of its entries or its tag', () => {
  const pieces = [
    ...subpathPieces(['./worker/usage', './worker/feedback']),
    ...uiPieces(['button.ts', 'share.ts', 'grid.ts'])
  ]
  const sources = [
    "import { feedbackDesk } from 'kithtown/worker/feedback'",
    "import { Button } from 'kithtown/ui/react/button'",
    '<st-share open></st-share>'
  ]
  expect(unusedPieces(pieces, sources)).toEqual(['worker/usage', 'ui/grid'])
})

test("Kith.town's own pieces are found under either name, and only there", () => {
  const pieces = [
    ...subpathPieces(['./kith/worker', './kith/worker/rooms', './kith/ui/ssr']),
    ...uiPieces(['campaign.ts', 'sign-in.ts', 'ssr.ts'], 'kith')
  ]
  expect(pieces.map(p => p.name)).toEqual([
    'kith/worker',
    'kith/worker/rooms',
    'kith/ui/campaign',
    'kith/ui/sign-in'
  ])
  const sources = [
    "import { RoomHub } from 'kithtown/kith/worker/rooms'",
    "import '@kithtown/worker/kith'",
    "import { SignIn } from 'kithtown/kith/ui/react/sign-in'"
  ]
  expect(unusedPieces(pieces, sources)).toEqual(['kith/ui/campaign'])
})

test('a longer name is not a use of a shorter one', () => {
  expect(unusedPieces(uiPieces(['sheet.ts']), ["import 'kithtown/ui/sheet-columns'"])).toEqual([
    'ui/sheet'
  ])
})

test("another library's ui path is not a use of the kit's", () => {
  expect(
    unusedPieces(uiPieces(['button.ts']), ["import { Button } from '@/components/ui/button'"])
  ).toEqual(['ui/button'])
  expect(unusedPieces(uiPieces(['button.ts']), ["import '@kithtown/ui/react/button'"])).toEqual([])
})

test('a preset extended from biome.jsonc is a use', () => {
  const site = mkdtempSync(join(tmpdir(), 'kit-usage-test-'))
  try {
    writeFileSync(join(site, 'biome.jsonc'), '{ "extends": ["kithtown/gates/biome"] }')
    expect(unusedPieces(subpathPieces(['./gates/biome']), readSources(site))).toEqual([])
  } finally {
    rmSync(site, { recursive: true, force: true })
  }
})

test("a subpath another kit package imports is in use, but kithtown's re-export is not a use", () => {
  const packages = mkdtempSync(join(tmpdir(), 'kit-packages-'))
  try {
    for (const [name, code] of [
      ['gates', "import { reportError } from '@kithtown/worker/errors'"],
      ['kithtown', "export * from '@kithtown/worker/usage'"]
    ] as const) {
      mkdirSync(join(packages, name, 'src'), { recursive: true })
      writeFileSync(join(packages, name, 'src', 'index.ts'), code)
    }
    expect(
      unusedPieces(subpathPieces(['./worker/errors', './worker/usage']), readKitSources(packages))
    ).toEqual(['worker/usage'])
  } finally {
    rmSync(packages, { recursive: true, force: true })
  }
})

test('exportedValues reads values, not types, schema constants or @internal ones', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-exports-'))
  try {
    writeFileSync(
      join(dir, 'index.ts'),
      `export * from './more'
export type { Lamp } from './lamp'
export interface Wick { lit: boolean }
export const LAMP_SQL = 'CREATE TABLE lamps (id TEXT)'
/**
 * For the tests.
 *
 * @internal
 */
export const LIMIT = 3
/** Lights it. */
export function light(): void {}
export function douse(): void {}
`
    )
    writeFileSync(join(dir, 'more.ts'), 'export const trim = 1\n')
    expect(exportedValues(join(dir, 'index.ts')).sort()).toEqual(['douse', 'light', 'trim'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('an export is used when a source imports it by name, from any path that has it', () => {
  const exports = [
    { subpath: 'bot', name: 'readInt' },
    { subpath: 'bot/custom-id', name: 'readInt' },
    { subpath: 'bot', name: 'light' },
    { subpath: 'core', name: 'defineGame' },
    { subpath: 'core', name: 'slug' },
    { subpath: 'worker/d1', name: 'd1Sql' },
    { subpath: 'kith/worker', name: 'kithNames' },
    { subpath: 'worker/usage', name: 'handleUsage' }
  ]
  const sources = [
    "import {\n  type Bot,\n  readInt as int\n} from 'kithtown/bot'",
    "import { defineGame } from 'kithtown'",
    "const slug = 1\nimport { light } from './lamp'",
    "const { d1Sql } = await import('@kithtown/worker/d1')",
    "import { kithNames } from '@kithtown/worker/kith'"
  ]
  expect(unusedExports(exports, sources)).toEqual([
    'bot: light',
    'core: slug',
    'worker/usage: handleUsage'
  ])
})

test("kitExports names this kit's own exports by their kithtown subpath", () => {
  const found = kitExports(join(import.meta.dir, '../packages')).map(e => `${e.subpath}: ${e.name}`)
  expect(found).toContain('core: defineGame')
  expect(found).toContain('worker/auth: createAuth')
  expect(found).toContain('kith/worker: siteGateway')
})

test('the gates and the Worker name one error report path', () => {
  const path = (file: string): string | undefined =>
    /ERROR_REPORT_PATH(?:: string)? = '([^']+)'/.exec(
      readFileSync(join(import.meta.dir, '../packages', file), 'utf8')
    )?.[1]
  expect(path('gates/src/error-wiring.ts')).toBeDefined()
  expect(path('gates/src/error-wiring.ts')).toBe(path('worker/src/errors/server.ts'))
})
