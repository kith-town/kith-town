import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CheckContext, CheckSpec } from './registry'
import type { GateEntry } from './repo'
import { builtinCheck, listedPaths, report } from './repo'
import { assertScanFloor } from './scan'

/** How `textFloor` reads the tree. */
export interface TextFloorOptions extends GateEntry {
  /** The smallest text a page may set, in pixels at the browser's own size. Default 12. */
  readonly min?: number
  /** The scan floor: fewer scanned files than this fails (see `assertScanFloor`). */
  readonly floor: number
  /** Which files hold styles. Default `.css`, `.astro`, `.svelte`, `.vue`, `.ts`, `.tsx`. */
  readonly source?: RegExp
  /** Files never read. Default tests, e2e specs, generated code, and pictures drawn at build (`og/`). */
  readonly skipFile?: RegExp
  /** The files to read; `git ls-files` (tracked and new) by default. */
  readonly paths?: (root: string) => readonly string[]
}

const SOURCE = /\.(css|astro|svelte|vue|tsx?)$/
/** Files whose text is no page's: tests, generated code, and pictures drawn at build (`og/`). */
export const TEXT_SKIP: RegExp =
  /(?:(?:^|\/)(?:__tests__|e2e|test|generated|og)\/|\.(?:test|e2e|gen|generated|d)\.[^.]+$)/

// `font-size`, the `font` shorthand, and a token named for text (`--st-text-sm`).
const SIZED =
  /(?:^|[\s;{"'`])(font-size|font|--(?:[\w-]*-)?(?:text|font-size)(?:-[\w-]*)?)\s*:\s*([^;{}\n]+)/g
const LENGTH = /(?<![\w.-])(\d*\.?\d+)(px|rem)\b/g

/** Each piece of text in `source` set under `min` pixels, as `line: declaration`. */
export function smallText(source: string, min = 12): string[] {
  const found: string[] = []
  // Same length, so a line number still holds.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, comment => comment.replace(/[^\n]/g, ' '))
  for (const match of code.matchAll(SIZED)) {
    const [whole, name = '', value = ''] = match
    // `600 14px / 1.2 …`: what follows the slash is the line's height.
    const sizes = name === 'font' ? (value.split('/')[0] ?? '') : value
    const small = [...sizes.matchAll(LENGTH)].some(([, amount, unit]) => {
      const pixels = Number(amount) * (unit === 'rem' ? 16 : 1)
      // Zero draws no text at all.
      return pixels > 0 && pixels < min
    })
    if (!small) continue
    const at = (match.index ?? 0) + whole.indexOf(name)
    found.push(`${code.slice(0, at).split('\n').length}: ${name}: ${value.trim()}`)
  }
  return found
}

/** Runs the text-floor gate at `context.root`. */
export function runTextFloor(context: CheckContext, options: TextFloorOptions): number {
  const min = options.min ?? 12
  const source = options.source ?? SOURCE
  const skip = options.skipFile ?? TEXT_SKIP
  const files = (options.paths ?? listedPaths)(context.root).filter(
    path => source.test(path) && !skip.test(path)
  )
  assertScanFloor('text-floor', files.length, options.floor)
  const problems = files.flatMap(path =>
    smallText(readFileSync(join(context.root, path), 'utf8'), min).map(
      line => `${path}:${line} is under ${min}px`
    )
  )
  return report(
    context,
    'text-floor',
    problems,
    `no text under ${min}px in ${files.length} files with styles`
  )
}

/** No page sets text smaller than `min` pixels (12): below that, many people cannot read it. */
export function textFloor(options: TextFloorOptions): CheckSpec {
  const min = options.min ?? 12
  return builtinCheck(
    {
      id: 'text-floor',
      guards: `no text set under ${min}px`,
      fix: `set it at ${min}px or more; if it doesn't fit, say less`
    },
    options,
    context => runTextFloor(context, options)
  )
}
