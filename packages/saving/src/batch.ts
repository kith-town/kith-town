import type { ApplyOp, Op, OpInput, Unit } from './op'

/** What a batch needs of the place the rows are kept. Every call is made inside one transaction. */
export interface BatchStore<Row, Kind extends string = string, Why extends string = string> {
  /** The op already stored under an id, whichever unit it is of. */
  readonly op: (id: string) => Pick<Op, 'id' | 'unitId' | 'seq'> | null
  /** The row as `applyOp` reads it. */
  readonly unitOf: (row: Row) => Unit<Kind>
  /** Stores an applied op and the body it leaves, together. */
  readonly put: (row: Row, unit: Unit<Kind>, op: Op<Why>) => void
  /** Runs `work` all or none: a throw inside it leaves nothing written. */
  readonly transaction: <T>(work: () => T) => T
}

export type BatchRefusal = { readonly ok: false; readonly opId: string } & (
  | { readonly reason: 'conflict'; readonly fields: string[] }
  | { readonly reason: 'invalid'; readonly message: string }
)

export type BatchResult =
  | {
      readonly ok: true
      readonly applied: { id: string; seq: number }[]
      /** Those applied now; the rest had landed before (a resend). */
      readonly fresh: string[]
    }
  | BatchRefusal

/** Rolls the transaction back, and is caught outside it. */
class Refused extends Error {
  constructor(readonly refusal: BatchRefusal) {
    super(refusal.reason)
  }
}

/** An id that names another unit's op: a defect, or somebody trying it on. */
export class OpOfAnother extends Error {}

/**
 * Applies a batch of ops as `author`'s, all or none: one edit is a batch of one, and value moved
 * between two units is one batch of both. An op already applied is passed over. `writable` answers
 * the row an op is for, and throws the site's own refusal where the author may not write it.
 */
export function applyBatch<Row, Kind extends string = string, Why extends string = string>(
  store: BatchStore<Row, Kind, Why>,
  applyOp: ApplyOp<Kind>,
  author: string,
  ops: readonly OpInput<Why>[],
  writable: (op: OpInput<Why>) => Row
): BatchResult {
  try {
    return store.transaction(() => {
      const applied: { id: string; seq: number }[] = []
      const fresh: string[] = []
      for (const input of ops) {
        const seen = store.op(input.id)
        if (seen !== null) {
          if (seen.unitId !== input.unitId)
            throw new OpOfAnother(`Op ${input.id} names another unit`)
          if (seen.seq !== null) applied.push({ id: seen.id, seq: seen.seq })
          continue
        }
        const row = writable(input)
        const result = applyOp(store.unitOf(row), input)
        if (!result.ok) {
          const { ok: _, ...why } = result
          throw new Refused({ ok: false, opId: input.id, ...why })
        }
        const { seq, before } = result
        store.put(row, result.unit, { ...input, author, state: 'applied', seq, before })
        applied.push({ id: input.id, seq })
        fresh.push(input.id)
      }
      return { ok: true, applied, fresh }
    })
  } catch (error) {
    if (error instanceof Refused) return error.refusal
    throw error
  }
}
