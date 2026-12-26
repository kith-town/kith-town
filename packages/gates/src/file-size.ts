import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CheckContext, CheckSpec } from './registry'
import type { GateEntry } from './repo'
import { builtinCheck, lineCount, listedPaths, report } from './repo'
import { assertScanFloor } from './scan'

/** How `fileSize` reads the tree. */
export interface FileSizeOptions extends GateEntry {
  /** The most lines a source file may have. Default 600. */
  readonly max?: number
  /**
   * Files already over `max` the day the gate landed, each held at its size: it may shrink, never
   * grow. Lower an entry when its file shrinks; delete it once the file is within `max`. A stale
   * entry fails, so slack never lingers. Never raise one, never add one: split the file.
   */
  readonly overBudget?: Readonly<Record<string, number>>
  /** The scan floor: fewer scanned files than this fails (see `assertScanFloor`). */
  readonly floor: number
  /** Which files count. Default `.ts`, `.tsx`, `.js`, `.mjs`. */
  readonly source?: RegExp
  /** Files never scanned. Default tests, e2e specs, `.gen.*` and `.d.ts`. */
  readonly skipFile?: RegExp
  /** The files to read; `git ls-files` (tracked and new) by default. */
  readonly paths?: (root: string) => readonly string[]
}

export const FILE_SIZE_DEFAULTS: {
  readonly max: number
  readonly source: RegExp
  /** Folders never scanned: tests, test support, generated code. */
  readonly skipDirs: readonly string[]
  readonly skipFile: RegExp
} = {
  max: 600,
  source: /\.(tsx?|m?js)$/,
  skipDirs: ['__tests__', 'e2e', 'test', 'generated', '_generated', 'node_modules'],
  skipFile: /\.(test|e2e|gen)\.[^.]+$|\.d\.ts$/
}

/** The repo-relative paths `fileSize` holds to a size. */
export function sizedFiles(
  paths: readonly string[],
  options: Partial<FileSizeOptions> = {}
): string[] {
  const source = options.source ?? FILE_SIZE_DEFAULTS.source
  const skipFile = options.skipFile ?? FILE_SIZE_DEFAULTS.skipFile
  const skipDirs = new Set(FILE_SIZE_DEFAULTS.skipDirs)
  return paths.filter(
    path =>
      source.test(path) &&
      !skipFile.test(path) &&
      !path.split('/').some(segment => skipDirs.has(segment))
  )
}

/** Every problem with `sizes` (path to lines) against the budgets, one per line. */
export function sizeProblems(
  sizes: ReadonlyMap<string, number>,
  overBudget: Readonly<Record<string, number>> = {},
  max: number = FILE_SIZE_DEFAULTS.max
): string[] {
  const problems: string[] = []
  for (const [path, lines] of sizes) {
    const budget = overBudget[path] ?? max
    if (lines > budget) {
      problems.push(
        path in overBudget
          ? `${path} is ${lines} lines, over the ${budget} it is held at. Split it; never raise its overBudget entry.`
          : `${path} is ${lines} lines, over the ${max}-line limit. Split it into modules; never add an overBudget entry.`
      )
    }
  }
  for (const [path, budget] of Object.entries(overBudget)) {
    const lines = sizes.get(path)
    if (lines === undefined) {
      problems.push(`overBudget names ${path}, which is not a scanned file. Delete the entry.`)
    } else if (lines <= max) {
      problems.push(
        `${path} is ${lines} lines, within the ${max}-line limit. Delete its overBudget entry (${budget}).`
      )
    } else if (lines < budget) {
      problems.push(
        `${path} is ${lines} lines, under the ${budget} it is held at. Lower its overBudget entry to ${lines}.`
      )
    }
  }
  return problems
}

/** Runs the file-size gate at `context.root`. */
export function runFileSize(context: CheckContext, options: FileSizeOptions): number {
  const max = options.max ?? FILE_SIZE_DEFAULTS.max
  const overBudget = options.overBudget ?? {}
  const files = sizedFiles((options.paths ?? listedPaths)(context.root), options)
  assertScanFloor('file-size', files.length, options.floor)
  const sizes = new Map(
    files.map(path => [path, lineCount(readFileSync(join(context.root, path), 'utf8'))])
  )
  return report(
    context,
    'file-size',
    sizeProblems(sizes, overBudget, max),
    `${files.length} source files within ${max} lines; ${Object.keys(overBudget).length} held at their size`
  )
}

/**
 * No source file grows past `max` lines (600). A file already over is held at its size in
 * `overBudget`, so it can shrink but never grow. Tests and generated files are not held.
 */
export function fileSize(options: FileSizeOptions): CheckSpec {
  const max = options.max ?? FILE_SIZE_DEFAULTS.max
  return builtinCheck(
    {
      id: 'file-size',
      guards: `no source file over ${max} lines; the files already over are held at their size`,
      fix: 'split the file into modules; lower its overBudget entry in gates.config.ts when it shrinks, delete it once within the limit; never raise or add one'
    },
    options,
    context => runFileSize(context, options)
  )
}
