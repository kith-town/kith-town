/** An edit met by a newer copy of its unit: what of it still goes, and what the player has to settle. */
import { bothMoved, type Clash, clashesOf, merge3, valueAt, withValueAt } from './merge'
import {
  type Body,
  diffBodies,
  fieldsOf,
  isBookkeeping,
  isEmptyOp,
  type OpInput,
  patched,
  sameValue
} from './op'
import type { Ask, Kept, QueueOptions, Waiting } from './queue'

/** `QueueOptions.align`'s answer. */
export interface Aligned {
  readonly base: Body
  readonly mine: Body
  readonly theirs: Body
  /** A merge of them as the site stores it. */
  readonly back: (merged: Body) => Body
}

/** A question, and the player's side of it as an edit of its own on the copy the keeper will have. */
export interface Asked {
  readonly ask: Ask
  readonly edit: Waiting
}

export interface Met {
  /** The edit as one made on the newer copy; null where nothing of it is left to send. */
  readonly edit: Waiting | null
  /** What both changed that is the player's to settle: the edit leaves the keeper's value there. */
  readonly asked: readonly Asked[]
}

export interface MeetRules extends Pick<QueueOptions, 'merge' | 'align' | 'isAuto' | 'newId'> {
  /** Default: every value is asked about. */
  readonly asks?: QueueOptions['asks']
}

const asStored = (base: Body, mine: Body, theirs: Body): Aligned => ({
  base,
  mine,
  theirs,
  back: merged => merged
})

/** An edit as one made on `kept`. What the rules ask about stays the keeper's until answered. */
export function meet(w: Waiting, kept: Kept, rules: MeetRules): Met {
  const { merge = merge3, align = asStored, newId = () => crypto.randomUUID() } = rules
  if (w.op.baseSeq === null && !('id' in w.was) && 'id' in w.op.patch)
    return { edit: whole(w, kept, newId), asked: [] }
  const { unitId } = w.op
  const stored = onlyFields(kept.body, w)
  const { base, mine, theirs, back } = align(w.was, patched(w.was, w.op), stored)
  const stamp = stampOf(kept)
  let both = rules.align ? merge3(base, mine, theirs) : inOrder(w, mine, theirs, stamp, merge)
  const clashes: Clash[] = []
  const isAuto = rules.isAuto?.(w.op.source) === true
  for (const clash of clashesOf(base, mine, theirs)) {
    // The site's own rule may have settled it some third way.
    const now = valueAt(both, clash.path)
    const isOpen = sameValue(now, clash.mine) || sameValue(now, clash.theirs)
    const isAsked = isOpen && !isAuto && rules.asks?.(clash, unitId) !== false
    if (isAsked) clashes.push(clash)
    const isOlder = rules.align !== undefined && timeOf(w, clash.path[0] ?? '') < stamp
    if (isAsked || isOlder) both = withValueAt(both, clash.path, clash.theirs)
  }
  const settled = back(both)
  const edit = editOn(w, kept, diffBodies(stored, settled), newId())
  const asked = clashes.map(clash => {
    const id = `ask:${unitId}:${clash.path.join('.')}`
    const change = diffBodies(settled, back(withValueAt(both, clash.path, clash.mine)))
    const { times: _, ...mineOn } = editOn(w, kept, change, id)
    return {
      ask: { ...clash, unitId, id: `${w.op.id}:${clash.path.join('.')}` },
      edit: { ...mineOn, was: settled, aside: { ask: clash } }
    }
  })
  return { edit: isEmptyOp(edit.op) ? null : edit, asked }
}

/** Whether the keeper's copy has had a value changed that the edit changes, even to the same. */
export function overlaps(
  w: Waiting,
  body: Body,
  { align = asStored }: Pick<MeetRules, 'align'>
): boolean {
  const { base, mine, theirs } = align(w.was, patched(w.was, w.op), onlyFields(body, w))
  return bothMoved(base, mine, theirs)
}

/**
 * What an edit set aside would change on a copy as it is now, its own values winning: what another
 * screen changed beside them stays, and what the copy already shows is not made twice.
 */
export function madeAgain(
  w: Pick<Waiting, 'op' | 'was'>,
  now: Body,
  rules: Pick<MeetRules, 'merge' | 'align'> = {}
): { patch: Body; unset: string[] } {
  const { merge = merge3, align = asStored } = rules
  const stored = onlyFields(now, w)
  const { base, mine, theirs, back } = align(w.was, patched(w.was, w.op), stored)
  const both = rules.align ? merge3(base, mine, theirs) : merge(base, mine, theirs)
  const { updatedAt: _, ...patch } = diffBodies(stored, back(both)).patch
  const { unset } = diffBodies(stored, back(both))
  return { patch, unset: unset.filter(field => !isBookkeeping(field)) }
}

/** An edit made on top of `gone`, as if that one had never been; null where nothing of it is left. */
export function without(
  w: Waiting,
  gone: Pick<Waiting, 'op' | 'was'>,
  rules: Pick<MeetRules, 'merge' | 'align'>
): Waiting | null {
  const moved = new Set(fieldsOf(gone.op).filter(field => !isBookkeeping(field)))
  // A whole body's field that was absent is known to be; of a partial one, only what it names.
  const before = (body: Body) => {
    const own = Object.entries(body).filter(([field]) => !moved.has(field))
    const started = Object.entries(gone.was).filter(([field]) => moved.has(field))
    return Object.fromEntries([...own, ...started])
  }
  if (![...moved].some(field => field in w.was || fieldsOf(w.op).includes(field))) return w
  const { merge = merge3, align = asStored } = rules
  const taken = (body: Body) => {
    const sides = align(
      patched(body, { patch: pick(gone, moved), unset: gone.op.unset }),
      body,
      before(body)
    )
    const { base, mine, theirs, back } = sides
    return back(rules.align ? merge3(base, mine, theirs) : merge(base, mine, theirs))
  }
  const was = taken(w.was)
  const { patch, unset } = diffBodies(was, taken(patched(w.was, w.op)))
  const { unset: _, ...op } = w.op
  const { updatedAt } = w.op.patch
  const next: OpInput = {
    ...op,
    patch: { ...patch, ...(updatedAt === undefined ? {} : { updatedAt }) },
    ...(unset.length === 0 ? {} : { unset })
  }
  return isEmptyOp(next) ? null : { ...w, op: next, was }
}

const pick = ({ op }: Pick<Waiting, 'op'>, fields: ReadonlySet<string>): Body =>
  Object.fromEntries(Object.entries(op.patch).filter(([field]) => fields.has(field)))

function editOn(
  w: Waiting,
  kept: Kept,
  { patch, unset }: { patch: Body; unset: readonly string[] },
  id: string
): Waiting {
  const { unset: _, ...op } = w.op
  const { updatedAt } = w.op.patch
  const next: OpInput = {
    ...op,
    id,
    baseSeq: kept.seq,
    patch: { ...patch, ...(updatedAt === undefined ? {} : { updatedAt }) },
    ...(unset.length === 0 ? {} : { unset })
  }
  const was = 'id' in w.was ? kept.body : onlyFields(kept.body, w)
  return { op: next, was, made: w.made, ...(w.times ? { times: w.times } : {}) }
}

/** A whole unit whose start is not known, met by a copy the keeper has: the newer one stands. */
function whole(w: Waiting, kept: Kept, newId: () => string): Waiting | null {
  if (w.op.at <= stampOf(kept)) return null
  const { patch } = diffBodies(kept.body, patched({}, w.op))
  const op = { ...w.op, id: newId(), baseSeq: kept.seq, patch }
  return isEmptyOp(op) ? null : { op, was: kept.body, made: w.made }
}

/**
 * An edit and the keeper's copy as one, the later of the two winning. The keeper stamps a copy
 * when it takes it. What of the edit is older than that goes under the copy, and the rest over it.
 */
function inOrder(
  w: Waiting,
  mine: Body,
  theirs: Body,
  stamp: number,
  merge: NonNullable<QueueOptions['merge']>
): Body {
  const isNew = (field: string) => timeOf(w, field) >= stamp
  const fields = fieldsOf(w.op).filter(field => !isBookkeeping(field))
  if (fields.every(isNew)) return merge(w.was, mine, theirs)
  if (!fields.some(isNew)) return merge(w.was, theirs, mine)
  const older = { ...mine }
  for (const field of fields.filter(isNew))
    if (Object.hasOwn(w.was, field)) older[field] = w.was[field]
    else Reflect.deleteProperty(older, field)
  return merge(older, mine, merge(w.was, theirs, older))
}

/** When an edit last changed a field. */
export const timeOf = ({ op, times }: Pick<Waiting, 'op' | 'times'>, field: string): number =>
  times?.[field] ?? op.at

/** Of a whole body all of it; where the edit knew only its own fields, those. */
function onlyFields(body: Body, { was, op }: Pick<Waiting, 'op' | 'was'>): Body {
  if ('id' in was) return body
  const fields = new Set([...Object.keys(was), ...fieldsOf(op)])
  return Object.fromEntries(Object.entries(body).filter(([field]) => fields.has(field)))
}

const stampOf = ({ at, body }: Kept): number =>
  at ?? (typeof body.updatedAt === 'number' ? body.updatedAt : 0)
