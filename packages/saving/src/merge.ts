import { mergeText } from './merge-text'
import { sameValue } from './op'

/**
 * Two edits of one saved thing, `mine` and `theirs`, both made from `base`. Each change is kept,
 * field by field; where both changed the same one, `mine` wins (`clashesOf` says where that was);
 * long text keeps both (`mergeText`). A list whose entries have a name of their own (`id`, `key`,
 * `slug`) merges entry by entry, and one either side removed stays removed. Any other list is one
 * value.
 */
export function merge3<T>(base: T, mine: T, theirs: T): T {
  return three(base, mine, theirs, [], []) as T
}

/** A way into a body: field names, and the names of entries in a list. */
export type Path = readonly string[]

/** One value both sides changed, each to something else. */
export interface Clash {
  readonly path: Path
  readonly mine: unknown
  readonly theirs: unknown
}

/** Where `merge3` had to drop a change of `theirs` for one of `mine`. */
export function clashesOf(base: unknown, mine: unknown, theirs: unknown): Clash[] {
  const clashes: Clash[] = []
  three(base, mine, theirs, [], clashes)
  return clashes
}

/**
 * Whether both sides moved one value, be it to the same one: two payments of one coin leave the same
 * purse, and only one is paid. So is a thing one side changed and the other took away.
 */
export function bothMoved(base: unknown, mine: unknown, theirs: unknown, isWhole = true): boolean {
  if (sameValue(base, mine) || sameValue(base, theirs)) return false
  const [b, m, t] = [base, mine, theirs].map(x => partsOf(x, isWhole))
  if (!m || !t || (base !== undefined && !b)) return true
  const keys = [...m.keys()].concat([...(b?.keys() ?? [])])
  return keys.some(
    key =>
      !(isWhole && key === 'updatedAt') && bothMoved(b?.get(key), m.get(key), t.get(key), false)
  )
}

/** What `merge3` merges one by one in a value, by name; undefined for a single value. */
function partsOf(x: unknown, isWhole: boolean): Map<string, unknown> | undefined {
  if (isEntries(x)) return new Map(x.map(e => [keyOf(e) as string, e]))
  return isFields(x) && (isWhole || !isTagged(x)) ? new Map(Object.entries(x)) : undefined
}

type Fields = Record<string, unknown>

const isFields = (x: unknown): x is Fields =>
  x !== null && typeof x === 'object' && !Array.isArray(x)

/** One value under a `kind` (a portrait): its fields only mean something together. */
const isTagged = (x: unknown) => isFields(x) && 'kind' in x && !('id' in x)

/** What names an entry in its list: an item carried has only its name. */
export function keyOf(e: unknown): string | null {
  if (!isFields(e)) return null
  const key = e.id ?? e.key ?? e.slug ?? ('qty' in e ? e.name : undefined)
  return typeof key === 'string' ? key : null
}

const isEntries = (x: unknown): x is Fields[] =>
  Array.isArray(x) && new Set(x.map(keyOf)).size === x.length && x.every(e => keyOf(e) !== null)

/** Notes rather than a name: worth keeping both edits of. */
const isLong = (s: string) => s.length > 60 || s.includes('\n')

function three(base: unknown, mine: unknown, theirs: unknown, at: Path, out: Clash[]): unknown {
  if (sameValue(mine, theirs) || sameValue(base, mine)) return theirs
  if (sameValue(base, theirs)) return mine
  if (isEntries(mine) && isEntries(theirs))
    return entries(isEntries(base) ? base : [], mine, theirs, at, out)
  // A whole body, or the fields an edit knew of it, is never one value.
  const apart = at.length === 0 || (!isTagged(mine) && !isTagged(theirs))
  if (apart && isFields(mine) && isFields(theirs))
    return fields(isFields(base) ? base : {}, mine, theirs, at, out)
  if (typeof base === 'string' && typeof mine === 'string' && typeof theirs === 'string')
    if (isLong(mine) || isLong(theirs)) return mergeText(base, mine, theirs)
  out.push({ path: at, mine, theirs })
  return mine
}

function fields(base: Fields, mine: Fields, theirs: Fields, at: Path, out: Clash[]): Fields {
  const merged: Fields = {}
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    // Every save stamps it, so it says nothing of what was changed.
    if (at.length === 0 && key === 'updatedAt') {
      merged[key] = mine[key] ?? theirs[key]
      continue
    }
    const value = three(base[key], mine[key], theirs[key], [...at, key], out)
    if (value !== undefined) merged[key] = value
  }
  return merged
}

function entries(base: Fields[], mine: Fields[], theirs: Fields[], at: Path, out: Clash[]) {
  const byKey = (list: Fields[]) => new Map(list.map(e => [keyOf(e) as string, e] as const))
  const [b, m, t] = [byKey(base), byKey(mine), byKey(theirs)]
  const keys = (list: Fields[]) => list.map(keyOf)
  // Their order stands, unless only this side moved entries; the other's new ones follow.
  const moved = !sameValue(keys(base), keys(mine)) && sameValue(keys(base), keys(theirs))
  const order = new Set(moved ? [...m.keys(), ...t.keys()] : [...t.keys(), ...m.keys()])
  const merged: Fields[] = []
  for (const key of order) {
    if (b.has(key) && !(m.has(key) && t.has(key))) continue
    const [one, two] = [m.get(key) ?? t.get(key), t.get(key) ?? m.get(key)]
    merged.push(three(b.get(key), one, two, [...at, key], out) as Fields)
  }
  return merged
}

/** What a body holds at a path; undefined where the way there is gone. */
export function valueAt(body: unknown, path: Path): unknown {
  return path.reduce<unknown>((x, key) => {
    if (Array.isArray(x)) return x.find(e => keyOf(e) === key)
    return isFields(x) ? x[key] : undefined
  }, body)
}

/** A body with one value put at a path, or as it was where the way there is gone. */
export function withValueAt<T>(body: T, path: Path, value: unknown): T {
  const [key, ...rest] = path
  if (key === undefined) return value as T
  if (Array.isArray(body))
    return body.map(e => (keyOf(e) === key ? withValueAt(e, rest, value) : e)) as T
  if (!isFields(body) || (rest.length > 0 && body[key] === undefined)) return body
  const next = { ...body, [key]: withValueAt(body[key], rest, value) }
  if (next[key] === undefined) Reflect.deleteProperty(next, key)
  return next as T
}
