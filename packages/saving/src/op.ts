/**
 * Ops: the only way a saved unit's body changes. An op is the change and the copy it was made
 * against, so the keeper of the rows (a D1 database, a room) can tell an edit made on top of the
 * newest copy from one made on an older one, and never has to choose between two whole bodies.
 *
 * Platform-neutral: the page runs `applyOp` to show a result at once, the keeper runs it to
 * decide, and the keeper's answer wins. It reads nothing but its arguments.
 */

export type Body = Record<string, unknown>

/** What an author sends. */
export interface OpInput<Why extends string = string> {
  /** Minted by the author's page; the keeper applies one id once, so sending it twice is safe. */
  readonly id: string
  readonly unitId: string
  /** The `headSeq` of the copy the author edited; `null` when it held none. */
  readonly baseSeq: number | null
  /** When it was made, epoch ms. */
  readonly at: number
  /** What sort of change it was, in the site's own words (a hand edit, a rules transaction). */
  readonly kind: Why
  /** The screen or robot it came from. */
  readonly source: string
  /** Each field it changes, whole. */
  readonly patch: Body
  /** Fields it takes away. */
  readonly unset?: readonly string[] | undefined
}

/** `proposed` and `declined` ops are kept in a log but are never part of a body. */
export type OpState = 'applied' | 'proposed' | 'declined'

/** An op as its keeper stores it. */
export interface Op<Why extends string = string> extends OpInput<Why> {
  readonly author: string
  readonly state: OpState
  /** The unit's number once applied; `null` while proposed or declined. */
  readonly seq: number | null
  /** What the written fields held, an absent one left out; filled in when applied. */
  readonly before: Body | null
}

/** A unit as its keeper holds it. */
export interface Unit<Kind extends string = string> {
  readonly kind: Kind
  readonly body: Body
  /** Grows with every op applied. */
  readonly headSeq: number
  /** The number of the op that last wrote each field; one no op wrote is absent. */
  readonly fieldSeqs: Readonly<Record<string, number>>
}

export type OpRefusal =
  | { readonly reason: 'conflict'; readonly fields: string[] }
  | { readonly reason: 'invalid'; readonly message: string }

export type OpResult<Kind extends string = string> =
  | { readonly ok: true; readonly unit: Unit<Kind>; readonly seq: number; readonly before: Body }
  | ({ readonly ok: false } & OpRefusal)

/** What a site says of its own kinds of unit. */
export interface UnitRules<Kind extends string> {
  /** The body as it may be stored (older fields filled in or dropped), or why it may not be. */
  readonly parse: (
    kind: Kind,
    body: Body
  ) => { readonly ok: true; readonly body: Body } | { readonly ok: false; readonly message: string }
  /** Whether an op may take this field away. Default: any but `id`. */
  readonly mayUnset?: ((kind: Kind, field: string) => boolean) | undefined
  /**
   * The unit's fields hang together (a class and its cards), so an op made on an older copy is
   * refused whatever it writes, and its author's page merges the two with the site's own rule.
   */
  readonly whole?: ((kind: Kind) => boolean) | undefined
}

/** Written by every save, so two ops never conflict over them. */
const BOOKKEEPING: ReadonlySet<string> = new Set(['updatedAt'])
export const isBookkeeping = (field: string): boolean => BOOKKEEPING.has(field)

/** Every field an op writes or takes away. */
export const fieldsOf = (op: Pick<OpInput, 'patch' | 'unset'>): string[] => [
  ...Object.keys(op.patch),
  ...(op.unset ?? [])
]

export type ApplyOp<Kind extends string = string> = (
  unit: Unit<Kind>,
  op: OpInput,
  /** The unit's number once applied, where the keeper has its own. Default: one more. */
  next?: number
) => OpResult<Kind>

/**
 * A site's `applyOp`. An op is refused, with nothing changed, when a field it writes was written
 * after the copy it was made against, or when the result is not a body the site stores. A field
 * nobody else wrote goes in, whatever else moved. Game rules are not here: the screen checks them
 * before it makes the op.
 */
export function createApplyOp<Kind extends string>(rules: UnitRules<Kind>): ApplyOp<Kind> {
  return (unit, op, next = unit.headSeq + 1) => {
    const unset = op.unset ?? []
    const written = fieldsOf(op)
    const { baseSeq } = op
    const whole = rules.whole?.(unit.kind) === true
    // First, so that a second device making the same unit is told of the one there.
    if (whole && baseSeq !== unit.headSeq) return { ok: false, reason: 'conflict', fields: written }
    if (written.includes('id'))
      return { ok: false, reason: 'invalid', message: 'An op cannot change a unit’s id' }
    const unknown = unset.find(field => rules.mayUnset?.(unit.kind, field) === false)
    if (unknown !== undefined)
      return { ok: false, reason: 'invalid', message: `cannot unset unknown field "${unknown}"` }

    if (!whole && baseSeq !== null) {
      const fields = written.filter(
        field => !isBookkeeping(field) && (unit.fieldSeqs[field] ?? 0) > baseSeq
      )
      if (fields.length > 0) return { ok: false, reason: 'conflict', fields }
    }

    const before: Body = {}
    for (const field of written)
      if (Object.hasOwn(unit.body, field)) before[field] = unit.body[field]
    const parsed = rules.parse(unit.kind, patched(unit.body, op))
    if (!parsed.ok) return { ok: false, reason: 'invalid', message: parsed.message }

    const seq = next
    const fieldSeqs = { ...unit.fieldSeqs }
    for (const field of written) if (!isBookkeeping(field)) fieldSeqs[field] = seq
    return {
      ok: true,
      unit: { kind: unit.kind, body: parsed.body, headSeq: seq, fieldSeqs },
      seq,
      before
    }
  }
}

/** A body with an op's change made to it, unchecked. */
export function patched(body: Body, op: Pick<OpInput, 'patch' | 'unset'>): Body {
  const next: Body = { ...body, ...op.patch }
  for (const field of op.unset ?? []) delete next[field]
  return next
}

/** Equal as JSON, which leaves an undefined field out as a saved copy does. */
export const sameValue = (a: unknown, b: unknown): boolean =>
  a === b || JSON.stringify(a) === JSON.stringify(b)

/** What takes `before` to `after`: only the fields that moved. */
export function diffBodies(before: Body, after: Body): { patch: Body; unset: string[] } {
  const patch: Body = {}
  for (const [field, value] of Object.entries(after))
    if (value !== undefined && !sameValue(before[field], value)) patch[field] = value
  const unset = Object.keys(before).filter(
    field => before[field] !== undefined && after[field] === undefined
  )
  return { patch, unset }
}

/** A page's edit as an op: what took `was` to `now`. The keeper stamps each copy itself. */
export function opOf(
  was: Body,
  now: Body,
  made: Pick<OpInput, 'unitId' | 'baseSeq' | 'at' | 'source'>
): OpInput {
  const { patch, unset } = diffBodies(was, now)
  Reflect.deleteProperty(patch, 'updatedAt')
  const gone = unset.filter(field => field !== 'updatedAt')
  return {
    id: crypto.randomUUID(),
    ...made,
    kind: 'manual',
    patch,
    ...(gone.length ? { unset: gone } : {})
  }
}

/** Whether an op changes nothing a reader would see. */
export const isEmptyOp = (op: Pick<OpInput, 'patch' | 'unset'>): boolean =>
  fieldsOf(op).every(isBookkeeping)

/** `a` then `b`, two unsent edits of one unit, as the one op that goes up: under `b`'s id. */
export function foldOps<O extends OpInput>(a: O, b: O): O {
  const patch: Body = { ...a.patch, ...b.patch }
  const unset = new Set((a.unset ?? []).filter(field => !(field in b.patch)))
  for (const field of b.unset ?? []) {
    unset.add(field)
    delete patch[field]
  }
  const { unset: _, ...rest } = b
  return {
    ...rest,
    baseSeq: a.baseSeq,
    patch,
    ...(unset.size === 0 ? {} : { unset: [...unset] })
  } as unknown as O
}
