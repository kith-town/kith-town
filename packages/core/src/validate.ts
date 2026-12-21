import { isSource } from './source'
import { slugify } from './slug'

/** One problem a dataset check found. Every check reports in this shape, so one report fits all. */
export interface Diagnostic {
  /** The check that found it: "ids", "slugs", "links". */
  readonly check: string
  /** The data file or collection it concerns. */
  readonly file: string
  /** Where in it: `[3].features[0]`, or the entity's slug. */
  readonly path: string
  readonly message: string
}

/** A game's data: each file or collection name to its rows. */
export type Dataset = Readonly<Record<string, readonly unknown[]>>

/** Diagnostics grouped by `check`, in the order each check was first seen. */
export function groupByCheck(diagnostics: readonly Diagnostic[]): Map<string, Diagnostic[]> {
  const grouped = new Map<string, Diagnostic[]>()
  for (const diagnostic of diagnostics) {
    const bucket = grouped.get(diagnostic.check)
    if (bucket) bucket.push(diagnostic)
    else grouped.set(diagnostic.check, [diagnostic])
  }
  return grouped
}

/** A plain report: one heading per check, then `file path: message` lines. */
export function formatDiagnostics(diagnostics: readonly Diagnostic[]): string {
  const lines: string[] = []
  for (const [check, list] of groupByCheck(diagnostics)) {
    lines.push(`✗ ${check} (${list.length})`)
    for (const d of list) lines.push(`  ${d.file}${d.path ? ` ${d.path}` : ''}: ${d.message}`)
  }
  return lines.join('\n')
}

/** The checks `--only=a,b` names, or all of them. Throws on an id it does not know. */
export function selectChecks<T extends { readonly id: string }>(
  checks: readonly T[],
  argv: readonly string[]
): T[] {
  const only = argv.find(arg => arg.startsWith('--only='))?.slice('--only='.length)
  if (only === undefined) return [...checks]
  const ids = only.split(',').filter(Boolean)
  if (ids.length === 0) throw new Error('--only names no check')
  const unknown = ids.filter(id => !checks.some(check => check.id === id))
  if (unknown.length > 0) {
    throw new Error(
      `unknown check(s): ${unknown.join(', ')}. Known: ${checks.map(c => c.id).join(', ')}`
    )
  }
  return checks.filter(check => ids.includes(check.id))
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Every value under `key` at any depth of `value`, with the path it sits at. */
function walkKey(
  value: unknown,
  key: string,
  path: string,
  visit: (found: unknown, path: string) => void
): void {
  if (Array.isArray(value)) {
    value.forEach((child, i) => {
      walkKey(child, key, `${path}[${i}]`, visit)
    })
    return
  }
  if (!isObject(value)) return
  for (const [k, child] of Object.entries(value)) {
    if (k === key) visit(child, path)
    else walkKey(child, key, `${path}.${k}`, visit)
  }
}

/** How `findDuplicateIds` reads ids. */
export interface IdOptions {
  /** The key ids sit under, at any depth of a row. Default `id`. */
  readonly key?: string
  /** A format every id must have (a UUID, a slug); a miss is reported. */
  readonly format?: (id: string) => boolean
  /** Files whose ids skip `format` (ones that use short semantic ids by design). */
  readonly formatExempt?: readonly string[]
}

/**
 * Ids at any depth of every row: each must be a string or number, have `format` if given, and be
 * unique within its file and across files. A new nested shape can't escape, since every key is
 * walked.
 */
export function findDuplicateIds(dataset: Dataset, options: IdOptions = {}): Diagnostic[] {
  const key = options.key ?? 'id'
  const exempt = new Set(options.formatExempt ?? [])
  const out: Diagnostic[] = []
  const seen = new Map<string, { file: string; path: string }[]>()
  for (const [file, rows] of Object.entries(dataset)) {
    walkKey(rows, key, '', (raw, path) => {
      if (typeof raw !== 'string' && typeof raw !== 'number') {
        out.push({ check: 'ids', file, path, message: `${key} is not a string or number` })
        return
      }
      const id = String(raw)
      if (options.format && !exempt.has(file) && !options.format(id)) {
        out.push({ check: 'ids', file, path, message: `${key} "${id}" has the wrong format` })
      }
      // The number 1 and the string "1" are different ids.
      const typed = `${typeof raw}:${id}`
      seen.set(typed, [...(seen.get(typed) ?? []), { file, path }])
    })
  }
  for (const [typed, places] of seen) {
    if (places.length < 2) continue
    const id = typed.slice(typed.indexOf(':') + 1)
    const [first, ...rest] = places
    if (!first) continue
    for (const place of rest) {
      out.push({
        check: 'ids',
        file: place.file,
        path: place.path,
        message: `${key} "${id}" is also used at ${first.file} ${first.path}`
      })
    }
  }
  return out
}

/** How `findSlugCollisions` reads slugs. */
export interface SlugOptions {
  /**
   * Every slug a row answers to. Default: its `slug`, or `slugify(name)` when it has none. Add a
   * row's former slugs here, since they still answer.
   */
  readonly slugsOf?: (row: unknown) => readonly string[]
  /**
   * How a slug collision names a row: its name and source, say, so the report says which two
   * entries to tell apart. Default its index, `[3]`.
   */
  readonly labelOf?: (row: unknown, index: number) => string
}

const defaultSlugsOf = (row: unknown): string[] => {
  if (!isObject(row)) return []
  if (typeof row.slug === 'string' && row.slug !== '') return [row.slug]
  if (typeof row.name === 'string' && row.name !== '') return [slugify(row.name)]
  return []
}

/**
 * Slugs two rows of one file share. Each file is one collection, so the second row would lose
 * its page, its API file and its lookups to the first. The same slug in two files is fine.
 */
export function findSlugCollisions(dataset: Dataset, options: SlugOptions = {}): Diagnostic[] {
  const slugsOf = options.slugsOf ?? defaultSlugsOf
  const out: Diagnostic[] = []
  for (const [file, rows] of Object.entries(dataset)) {
    const bySlug = new Map<string, number[]>()
    rows.forEach((row, i) => {
      for (const slug of new Set(slugsOf(row))) bySlug.set(slug, [...(bySlug.get(slug) ?? []), i])
    })
    for (const [slug, rowsAt] of bySlug) {
      if (rowsAt.length < 2) continue
      const label = (i: number): string =>
        options.labelOf ? `[${i}] ${options.labelOf(rows[i], i)}` : `[${i}]`
      out.push({
        check: 'slugs',
        file,
        path: slug,
        message: `rows ${rowsAt.map(label).join(', ')} share the slug "${slug}"`
      })
    }
  }
  return out
}

/**
 * One kind of link: rows of `from` point at slugs of `to`. `slugs` reads them from a row (an
 * array, one field, or none).
 */
export interface LinkRule {
  readonly from: string
  readonly to: string
  readonly slugs: (row: unknown) => readonly string[]
}

/** Links whose target is not a slug of its collection, as `from/slug -> to/target`. */
export function findBrokenLinks(
  dataset: Dataset,
  rules: readonly LinkRule[],
  options: SlugOptions = {}
): Diagnostic[] {
  const slugsOf = options.slugsOf ?? defaultSlugsOf
  const index = new Map<string, Set<string>>()
  const slugsIn = (collection: string): Set<string> => {
    let set = index.get(collection)
    if (!set) {
      const rows = Object.hasOwn(dataset, collection) ? (dataset[collection] ?? []) : []
      set = new Set(rows.flatMap(row => [...slugsOf(row)]))
      index.set(collection, set)
    }
    return set
  }
  const out: Diagnostic[] = []
  for (const rule of rules) {
    const missing = [rule.from, rule.to].filter(name => !Object.hasOwn(dataset, name))
    if (missing.length > 0) {
      for (const name of new Set(missing)) {
        out.push({ check: 'links', file: rule.from, path: '', message: `no collection "${name}"` })
      }
      continue
    }
    for (const row of dataset[rule.from] ?? []) {
      const own = slugsOf(row)[0] ?? '?'
      for (const target of rule.slugs(row)) {
        if (slugsIn(rule.to).has(target)) continue
        out.push({
          check: 'links',
          file: rule.from,
          path: own,
          message: `${rule.from}/${own} -> ${rule.to}/${target}: no such entry`
        })
      }
    }
  }
  return out
}

/** A citation as an object holding one writes it: `source` as a `Source`, or as a name. */
const citationOf = (holder: Record<string, unknown>): string | undefined => {
  const { source } = holder
  if (isSource(source)) return JSON.stringify([source.book, source.page])
  if (typeof source === 'string') return JSON.stringify([source, holder.booklet, holder.page])
  return undefined
}

/**
 * `additionalSources` entries, at any depth, that repeat the citation of the object they sit on:
 * they add nothing and read as two printings. Sources are written either as a `Source`
 * (`source: { book, page }`) or flat (`source`, `booklet`, `page` beside each other).
 */
export function findSelfCitations(dataset: Dataset): Diagnostic[] {
  const out: Diagnostic[] = []
  const walk = (node: unknown, file: string, path: string): void => {
    if (Array.isArray(node)) {
      node.forEach((child, i) => {
        walk(child, file, `${path}[${i}]`)
      })
      return
    }
    if (!isObject(node)) return
    const own = citationOf(node)
    if (own !== undefined && Array.isArray(node.additionalSources)) {
      node.additionalSources.forEach((extra, i) => {
        if (!isObject(extra)) return
        const other = isSource(extra) ? JSON.stringify([extra.book, extra.page]) : citationOf(extra)
        if (other === own) {
          out.push({
            check: 'self-citations',
            file,
            path: `${path}.additionalSources[${i}]`,
            message: 'repeats the citation it sits beside'
          })
        }
      })
    }
    for (const [key, child] of Object.entries(node)) walk(child, file, `${path}.${key}`)
  }
  for (const [file, rows] of Object.entries(dataset)) walk(rows, file, '')
  return out
}

/**
 * Keys spelled twice in one object, at any depth of a JSON file's text. `JSON.parse` keeps the
 * last and says nothing, so the text above it is dead: only the raw text shows it. Each is
 * reported with the 1-based line of every copy.
 */
export function findDuplicateKeys(text: string, file: string): Diagnostic[] {
  interface Frame {
    readonly kind: 'object' | 'array'
    readonly path: string
    readonly seen: Map<string, number[]>
    index: number
    key: string
    expectKey: boolean
  }
  const out: Diagnostic[] = []
  const stack: Frame[] = []
  let line = 1
  let i = 0
  const childPath = (): string => {
    const top = stack.at(-1)
    if (!top) return ''
    return top.kind === 'object' ? `${top.path}.${top.key}` : `${top.path}[${top.index}]`
  }
  while (i < text.length) {
    const ch = text[i]
    if (ch === '\n') line++
    if (ch === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1
      const raw = text.slice(i, j + 1)
      const top = stack.at(-1)
      if (top?.kind === 'object' && top.expectKey) {
        let key = raw.slice(1, -1)
        try {
          key = JSON.parse(raw) as string
        } catch {}
        top.key = key
        top.seen.set(key, [...(top.seen.get(key) ?? []), line])
        top.expectKey = false
      }
      i = j + 1
      continue
    }
    if (ch === '{' || ch === '[') {
      stack.push({
        kind: ch === '{' ? 'object' : 'array',
        path: childPath(),
        seen: new Map(),
        index: 0,
        key: '',
        expectKey: ch === '{'
      })
    } else if (ch === '}' || ch === ']') {
      const frame = stack.pop()
      for (const [key, lines] of frame?.seen ?? []) {
        if (lines.length < 2) continue
        out.push({
          check: 'duplicate-keys',
          file,
          path: frame?.path ?? '',
          message: `"${key}" is written ${lines.length} times (lines ${lines.join(', ')}); only the last is read`
        })
      }
    } else if (ch === ',') {
      const top = stack.at(-1)
      if (top?.kind === 'object') top.expectKey = true
      else if (top) top.index++
    }
    i++
  }
  return out
}

/**
 * The Standard Schema interface (standardschema.dev), which zod, valibot and arktype implement.
 * Copied here, as the spec intends, so the kit takes any of them without depending on one.
 */
export interface StandardSchemaV1<Input = unknown, Output = Input> {
  readonly '~standard': {
    readonly version: 1
    readonly vendor: string
    readonly validate: (
      value: unknown
    ) => StandardSchemaV1.Result<Output> | Promise<StandardSchemaV1.Result<Output>>
    readonly types?: { readonly input: Input; readonly output: Output } | undefined
  }
}

export declare namespace StandardSchemaV1 {
  type Result<Output> = SuccessResult<Output> | FailureResult
  interface SuccessResult<Output> {
    readonly value: Output
    readonly issues?: undefined
  }
  interface FailureResult {
    readonly issues: readonly Issue[]
  }
  interface Issue {
    readonly message: string
    readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] | undefined
  }
}

const issuePath = (issue: StandardSchemaV1.Issue): string =>
  (issue.path ?? [])
    .map(part => {
      const key = typeof part === 'object' ? part.key : part
      return typeof key === 'number' ? `[${key}]` : `.${String(key)}`
    })
    .join('')

/**
 * Every row of each collection checked against its schema (any Standard Schema: zod, valibot,
 * arktype). A collection with no schema, or a schema with no collection, is reported too.
 */
export async function validateCollections(
  dataset: Dataset,
  schemas: Readonly<Record<string, StandardSchemaV1>>
): Promise<Diagnostic[]> {
  const out: Diagnostic[] = []
  for (const file of Object.keys(dataset)) {
    if (!Object.hasOwn(schemas, file)) {
      out.push({ check: 'schema', file, path: '', message: 'no schema for this collection' })
    }
  }
  for (const [file, schema] of Object.entries(schemas)) {
    const rows = Object.hasOwn(dataset, file) ? dataset[file] : undefined
    if (!rows) {
      out.push({ check: 'schema', file, path: '', message: 'no data for this schema' })
      continue
    }
    for (const [i, row] of rows.entries()) {
      const result = await schema['~standard'].validate(row)
      for (const issue of result.issues ?? []) {
        out.push({
          check: 'schema',
          file,
          path: `[${i}]${issuePath(issue)}`,
          message: issue.message
        })
      }
    }
  }
  return out
}
