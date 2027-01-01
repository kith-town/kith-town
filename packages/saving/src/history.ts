/** What was done to a unit: its edits as a log a player reads, and one of them taken back. */
import { keyOf } from './merge'
import { type Body, fieldsOf, isBookkeeping, type Op, sameValue } from './op'

/** One field an edit moved; an absent side is undefined. */
export interface FieldChange {
  readonly field: string
  readonly before: unknown
  readonly after: unknown
}

/**
 * A log's line: one field of one edit. A side reads `null` where the field was
 * absent, as JSON has no undefined: `before ?? undefined` makes it a `FieldChange` again.
 */
export interface LogRow<Why extends string = string> {
  /** `<op id>:<field>`. */
  readonly _id: string
  readonly field: string
  readonly before: unknown
  readonly after: unknown
  readonly ts: number
  readonly kind: Why
  readonly source: string
  readonly state: 'applied' | 'proposed'
}

/** A unit's log from its edits, newest first, at most `most` rows; a declined one is not history. */
export function entityLog<Why extends string>(ops: readonly Op<Why>[], most = 100): LogRow<Why>[] {
  return ops
    .flatMap(op => {
      const { state } = op
      if (state === 'declined') return []
      return fieldsOf(op)
        .filter(field => !isBookkeeping(field))
        .map(field => ({
          _id: `${op.id}:${field}`,
          ts: op.at,
          kind: op.kind,
          field,
          before: op.before?.[field] ?? null,
          after: op.patch[field] ?? null,
          source: op.source,
          state
        }))
    })
    .sort((a, b) => b.ts - a.ts)
    .slice(0, most)
}

const listOf = (value: unknown): readonly unknown[] | null =>
  value === undefined || value === null ? [] : Array.isArray(value) ? value : null

const recordOf = (value: unknown): Body | null => {
  if (value === undefined || value === null) return {}
  return typeof value === 'object' && !Array.isArray(value) ? (value as Body) : null
}

interface Placed {
  readonly item: unknown
  /** Its place in the list it was taken from. */
  readonly at: number
}

/** What `from` holds that `to` does not, by value, counting repeats, each with its place in `from`. */
function without(from: readonly unknown[], to: readonly unknown[]): Placed[] {
  const left = [...to]
  return from.flatMap((item, at) => {
    const found = left.findIndex(other => sameValue(item, other))
    if (found === -1) return [{ item, at }]
    left.splice(found, 1)
    return []
  })
}

/** Where in `list` the thing at `before[at]` goes back. */
function placeOf(list: readonly unknown[], before: readonly unknown[], at: number): number {
  // After the nearest thing that stood before it and is still there…
  for (let earlier = at - 1; earlier >= 0; earlier--) {
    const found = list.findIndex(other => sameValue(other, before[earlier]))
    if (found !== -1) return found + 1
  }
  // …else ahead of the nearest that stood after it, else at the end.
  for (let later = at + 1; later < before.length; later++) {
    const found = list.findIndex(other => sameValue(other, before[later]))
    if (found !== -1) return found
  }
  return list.length
}

/**
 * A list as it is now with one move taken back: what the move took off goes back where it stood,
 * what it put on comes off (one of each, where it is still there), and a thing it altered (the same
 * name) has what the move changed of it put back. The rest stays.
 */
function listBack(
  now: readonly unknown[],
  before: readonly unknown[],
  after: readonly unknown[]
): unknown[] {
  const result = [...now]
  const removed = without(before, after)
  const added = without(after, before)
  if (removed.length === 0 && added.length === 0) return orderBack(now, before)
  for (const { item } of added) {
    const key = keyOf(item)
    const was = key === null ? -1 : removed.findIndex(old => keyOf(old.item) === key)
    const at = result.findIndex(other =>
      key === null ? sameValue(item, other) : keyOf(other) === key
    )
    if (was !== -1) {
      // Altered: back to how it read, unless it has gone since.
      const [old] = removed.splice(was, 1)
      if (at !== -1) result[at] = recordBack(result[at] as Body, old?.item as Body, item as Body)
    } else if (at !== -1) result.splice(at, 1)
  }
  for (const { item, at } of removed) {
    // Put back since by another hand.
    const key = keyOf(item)
    if (key !== null && result.some(other => keyOf(other) === key)) continue
    result.splice(placeOf(result, before, at), 0, item)
  }
  return result
}

/** A list whose things an edit only moved about, in the order they had; what came since stays put. */
function orderBack(now: readonly unknown[], before: readonly unknown[]): unknown[] {
  const left: unknown[] = [...now]
  const places: number[] = []
  const things = before.flatMap(item => {
    const at = left.findIndex(other => other !== TAKEN && sameValue(item, other))
    if (at === -1) return []
    left[at] = TAKEN
    places.push(at)
    return [item]
  })
  places.sort((a, b) => a - b)
  const result = [...now]
  places.forEach((place, at) => {
    result[place] = things[at]
  })
  return result
}
const TAKEN = Symbol('taken')

/** A record as it is now with one move taken back, key by key. */
function recordBack(now: Body, before: Body, after: Body): Body {
  const result = { ...now }
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (sameValue(before[key], after[key])) continue
    if (key in before) result[key] = before[key]
    else delete result[key]
  }
  return result
}

/**
 * One edit taken back on the body as it is now, as the fields to write (undefined: to take away).
 * Of a list or a record only what the edit moved goes back, so a later change beside it stays; any
 * other field is set to what it was.
 */
export function takenBack(changes: readonly FieldChange[], now: Readonly<Body>): Body {
  return Object.fromEntries(
    changes.map(({ field, before, after }) => [field, valueBack(now[field], before, after)])
  )
}

function valueBack(now: unknown, before: unknown, after: unknown): unknown {
  if (Array.isArray(before) || Array.isArray(after)) {
    const [list, was, became] = [listOf(now), listOf(before), listOf(after)]
    return list && was && became ? listBack(list, was, became) : before
  }
  // Absent on both sides, or one plain value for another.
  const isRecord = [before, after].some(side => side !== null && typeof side === 'object')
  const [record, was, became] = [recordOf(now), recordOf(before), recordOf(after)]
  if (!isRecord || !record || !was || !became) return before
  const result = recordBack(record, was, became)
  // A record the edit made goes with the last of what is in it.
  const isNew = before === undefined || before === null
  return isNew && Object.keys(result).length === 0 ? undefined : result
}
