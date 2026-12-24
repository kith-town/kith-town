import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CheckContext, CheckSpec } from './registry'
import type { GateEntry } from './repo'
import { builtinCheck, listedPaths, report } from './repo'
import { assertScanFloor } from './scan'
import { TEXT_SKIP } from './text-floor'

/** A place that keeps a size of its own, and why. One that excuses nothing any more fails. */
export interface ScaleException {
  /** The rule's selector as written (spaces collapsed), or a pattern; a block around it counts too. */
  readonly selector: string | RegExp
  readonly why: string
}

/** The steps one kind of size may take. `0` and `inherit` (and its like) are always allowed. */
export interface ScaleSteps {
  /** The tokens that hold the scale, by name: `--text-ui`. */
  readonly tokens?: readonly string[]
  /** Sizes written out: `4px`, `50%`. */
  readonly values?: readonly string[]
  readonly except?: readonly ScaleException[]
}

/** How `styleScale` reads the tree, and the site's own scale. */
export interface StyleScaleOptions extends GateEntry {
  /** `font-size`, and the size in `font`. */
  readonly text?: ScaleSteps
  /**
   * `gap`, `margin` and `padding`: each `px` or `rem` length in them, as pixels, either side of
   * zero. A token, a percentage, or a length measured off the text or the window (`em`, `vw`) passes.
   */
  readonly spacing?: ScaleSteps
  /** `border-radius` and each corner's own. */
  readonly corners?: ScaleSteps
  /** The scan floor: fewer scanned files than this fails (see `assertScanFloor`). */
  readonly floor: number
  /** Which files hold the site's styles. Default `.css`, `.astro`, `.svelte`, `.vue`, `.tsx`, `.jsx`. */
  readonly source?: RegExp
  /** Files never read. Default tests, e2e specs, generated code, and pictures drawn at build (`og/`). */
  readonly skipFile?: RegExp
  /** The files to read; `git ls-files` (tracked and new) by default. */
  readonly paths?: (root: string) => readonly string[]
}

type Kind = 'text' | 'spacing' | 'corners'
type Scale = Pick<StyleScaleOptions, Kind>

const KINDS: readonly { kind: Kind; property: RegExp; says: string }[] = [
  { kind: 'text', property: /^font(-size)?$/, says: 'text' },
  {
    kind: 'spacing',
    property: /^((row-|column-)?gap|(margin|padding)(-[a-z-]+)?)$/,
    says: 'spacing'
  },
  { kind: 'corners', property: /^border-([a-z]+-)*radius$/, says: 'corner' }
]

const SOURCE = /\.(css|astro|svelte|vue|[jt]sx)$/
const KEYWORD = /^(0(px|rem)?|inherit|initial|unset|revert|revert-layer)$/
const FONT_KEYWORD = /^((xx?|xxx)-(small|large)|small|medium|large|smaller|larger|math)$/
const LENGTH = /(?<![\w.-])-?(\d+(?:\.\d+)?|\.\d+)(px|rem)\b/g

interface Declaration {
  readonly line: number
  /** The rules it stands in, outermost first; none for a `style` attribute. */
  readonly within: readonly string[]
  readonly property: string
  readonly value: string
}

/** Blanks what `pattern` matches at the same length, so a line number still holds. */
const blank = (text: string, pattern: RegExp): string =>
  text.replace(pattern, found => found.replace(/[^\n]/g, ' '))

/** `value` cut at its top-level spaces, commas and slashes, which stand as parts of their own. */
function parts(value: string): string[] {
  const out: string[] = []
  let depth = 0
  let part = ''
  const end = (): void => {
    if (part !== '') out.push(part)
    part = ''
  }
  for (const char of value) {
    if (depth === 0 && /[\s,/]/.test(char)) {
      end()
      if (char === '/') out.push(char)
      continue
    }
    if (char === '(') depth++
    if (char === ')') depth--
    part += char
  }
  end()
  return out
}

/** Every declaration in a stylesheet, but for what is set for paper. */
function inCss(css: string): Declaration[] {
  const found: Declaration[] = []
  // A brace or a semicolon in a string or an address (a `data:` picture) ends nothing.
  const code = blank(
    blank(css, /\/\*[\s\S]*?\*\//g),
    /url\([^)]*\)|"[^"\n]*[{};][^"\n]*"|'[^'\n]*[{};][^'\n]*'/g
  )
  const open: string[] = []
  let from = 0
  for (const mark of code.matchAll(/[{};]/g)) {
    const said = code.slice(from, mark.index)
    const start = from + said.length - said.trimStart().length
    from = mark.index + 1
    if (mark[0] === '{') {
      open.push(said.trim().replace(/\s+/g, ' '))
      continue
    }
    const [, property, value] = said.trim().match(/^([a-z-]+)\s*:\s*([\s\S]+)$/) ?? []
    if (property && value && !open.some(block => /^@media\b.*(?<!not )\bprint\b/.test(block)))
      found.push({
        line: code.slice(0, start).split('\n').length,
        within: [...open],
        property,
        value: value.replace(/\s*!important$/, '').replace(/\s+/g, ' ')
      })
    if (mark[0] === '}') open.pop()
  }
  return found
}

/** The sizes written out in `style={{ … }}`: a number is pixels, and what is worked out is not read. */
function inJsx(source: string): Declaration[] {
  const code = blank(source, /\/\*[\s\S]*?\*\//g)
  return [...code.matchAll(/\bstyle=\{\{([\s\S]*?)\}\}/g)].flatMap(style =>
    [
      ...(style[1] ?? '').matchAll(
        /(?<![\w$'"-])([a-z][A-Za-z]*)\s*:\s*(?:(-?(?:\d+(?:\.\d+)?|\.\d+))|'([^']*)'|"([^"]*)")(?=\s*(?:,|$))/g
      )
    ].map(([whole, name = '', pixels, single, double], index, all) => ({
      line: code
        .slice(0, style.index + style[0].indexOf('{{') + 2 + (all[index]?.index ?? 0))
        .split('\n').length,
      within: [],
      property: name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`),
      value: pixels === undefined ? (single ?? double ?? whole) : `${pixels}px`
    }))
  )
}

/** The declarations a file makes: a stylesheet's, a component's `<style>`, or its `style={{ … }}`. */
function declarations(path: string, source: string): Declaration[] {
  if (/\.[jt]sx$/.test(path)) return inJsx(source)
  if (path.endsWith('.css')) return inCss(source)
  return [
    ...inCss(blank(source, /(^|<\/style>)[\s\S]*?(<style[^>]*>|$)/g)),
    ...(path.endsWith('.astro') ? inJsx(source) : [])
  ]
}

/** Whether `part` is a step: a token (with a fallback or not), a size written out, or a keyword. */
function isStep(part: string, steps: ScaleSteps): boolean {
  const token = part.match(/^var\(\s*(--[\w-]+)\s*(?:,[\s\S]*)?\)$/)?.[1]
  if (token !== undefined) return steps.tokens?.includes(token) ?? false
  return KEYWORD.test(part) || (steps.values?.includes(part) ?? false)
}

/** The size in a `font` shorthand: before its slash, else the first part that can only be a size. */
function fontSize(value: string, steps: ScaleSteps): string | undefined {
  const all = parts(value)
  const slash = all.indexOf('/')
  if (slash > 0) return all[slash - 1]
  const size = all.find(
    part =>
      (/^var\(/.test(part) && isStep(part, steps)) ||
      /^((\d+(\.\d+)?|\.\d+)(%|[a-z]+)|(calc|clamp|min|max)\([\s\S]*\))$/.test(part) ||
      FONT_KEYWORD.test(part)
  )
  // No size in sight: a token that is no step stands where it should. A whole font in one says nothing.
  return size ?? (all.length > 1 ? all.find(part => /^var\(/.test(part)) : undefined)
}

const pixels = (amount: string, unit: string): number => Number(amount) * (unit === 'rem' ? 16 : 1)

function onScale(kind: Kind, { property, value }: Declaration, steps: ScaleSteps): boolean {
  if (kind === 'text') {
    const size = property === 'font' ? fontSize(value, steps) : value
    return size === undefined || isStep(size, steps)
  }
  if (kind === 'corners') return parts(value).every(part => part === '/' || isStep(part, steps))
  const allowed = new Set(
    (steps.values ?? []).flatMap(step =>
      [...step.matchAll(LENGTH)].map(([, amount = '', unit = '']) => pixels(amount, unit))
    )
  )
  return [...value.matchAll(LENGTH)].every(([, amount = '', unit = '']) => {
    const size = pixels(amount, unit)
    return size === 0 || allowed.has(size)
  })
}

const covers = ({ selector }: ScaleException, within: readonly string[]): boolean =>
  within.some(block => (typeof selector === 'string' ? block === selector : selector.test(block)))

/** Every size in `files` (path to text) that is not a step of `scale`, and every idle exception. */
export function scaleProblems(files: ReadonlyMap<string, string>, scale: Scale): string[] {
  const problems: string[] = []
  const used = new Set<ScaleException>()
  for (const [path, source] of files) {
    for (const declaration of declarations(path, source)) {
      const { property, value, line, within } = declaration
      const entry = KINDS.find(({ property: names }) => names.test(property))
      const steps = entry && scale[entry.kind]
      if (!entry || !steps || onScale(entry.kind, declaration, steps)) continue
      const excused = (steps.except ?? []).filter(exception => covers(exception, within))
      for (const exception of excused) used.add(exception)
      if (excused.length === 0)
        problems.push(`${path}:${line}: ${property}: ${value} is not on the ${entry.says} scale`)
    }
  }
  for (const { kind, says } of KINDS)
    for (const exception of scale[kind]?.except ?? [])
      if (!used.has(exception))
        problems.push(
          `the ${says} exception ${String(exception.selector)} excuses nothing now: delete it`
        )
  return problems
}

/** Runs the style-scale gate at `context.root`. */
export function runStyleScale(context: CheckContext, options: StyleScaleOptions): number {
  const source = options.source ?? SOURCE
  const skip = options.skipFile ?? TEXT_SKIP
  const files = (options.paths ?? listedPaths)(context.root).filter(
    path => source.test(path) && !skip.test(path)
  )
  assertScanFloor('style-scale', files.length, options.floor)
  return report(
    context,
    'style-scale',
    scaleProblems(
      new Map(files.map(path => [path, readFileSync(join(context.root, path), 'utf8')])),
      options
    ),
    `every size in ${files.length} files is on the site's scale`
  )
}

/** Every text size, and with `spacing` and `corners` those too, is a step of the site's own scale. */
export function styleScale(options: StyleScaleOptions): CheckSpec {
  return builtinCheck(
    {
      id: 'style-scale',
      guards: 'every text size, gap and corner the site holds to a scale is one of its own steps',
      fix: "use the nearest step of the site's scale (its entry in gates.config.ts lists them)"
    },
    options,
    context => runStyleScale(context, options)
  )
}
