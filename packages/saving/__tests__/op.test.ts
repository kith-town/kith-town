import { expect, it } from 'bun:test'
import { applyBatch, OpOfAnother } from '../src/batch'
import { createApplyOp, diffBodies, foldOps, type OpInput, type Unit } from '../src/op'

const applyOp = createApplyOp<'ship' | 'sheet'>({
  parse: (_, body) =>
    typeof body.name === 'string' ? { ok: true, body } : { ok: false, message: 'no name' },
  mayUnset: (_, field) => field !== 'name',
  whole: kind => kind === 'sheet'
})
const unit = (kind: 'ship' | 'sheet' = 'ship'): Unit<'ship' | 'sheet'> => ({
  kind,
  body: { id: 'u', name: 'Gull', hull: 3, crew: 2 },
  headSeq: 4,
  fieldSeqs: { hull: 4, crew: 2 }
})
const op = (patch: Record<string, unknown>, baseSeq: number | null = 4, id = 'op'): OpInput => ({
  id,
  unitId: 'u',
  baseSeq,
  at: 1,
  kind: 'manual',
  source: 'page',
  patch
})

it('applies an op, and says what was there before', () => {
  const result = applyOp(unit(), op({ hull: 5, flag: 'red' }))
  expect(result).toMatchObject({ ok: true, seq: 5, before: { hull: 3 } })
  expect(result.ok && result.unit).toMatchObject({
    body: { hull: 5, flag: 'red', crew: 2 },
    headSeq: 5,
    fieldSeqs: { hull: 5, flag: 5, crew: 2 }
  })
})

it('refuses a field written since the copy it was made on, and takes one nobody wrote', () => {
  expect(applyOp(unit(), op({ hull: 5 }, 3))).toEqual({
    ok: false,
    reason: 'conflict',
    fields: ['hull']
  })
  expect(applyOp(unit(), op({ crew: 9, updatedAt: 9 }, 3)).ok).toBe(true)
})

it('takes nothing made on an older copy of a unit whose fields hang together', () => {
  expect(applyOp(unit('sheet'), op({ crew: 9 }, 3)).ok).toBe(false)
  expect(applyOp(unit('sheet'), op({ crew: 9 }, 4)).ok).toBe(true)
})

it('refuses another id, a field it may not take away, and a body the site does not store', () => {
  expect(applyOp(unit(), op({ id: 'x' })).ok).toBe(false)
  expect(applyOp(unit(), { ...op({}), unset: ['name'] }).ok).toBe(false)
  expect(applyOp(unit(), op({ name: 3 }))).toMatchObject({ reason: 'invalid', message: 'no name' })
})

it('finds what moved, and folds two unsent edits into one that does the same', () => {
  expect(diffBodies({ a: 1, b: [1], c: 1 }, { a: 1, b: [1, 2], d: 0 })).toEqual({
    patch: { b: [1, 2], d: 0 },
    unset: ['c']
  })
  const a = { ...op({ hull: 1, crew: 1 }, 4, 'a'), unset: ['flag', 'sail'] }
  const b = { ...op({ flag: 'blue', hull: 2 }, 7, 'b'), unset: ['crew'] }
  const both = foldOps(a, b)
  expect(both).toMatchObject({ id: 'b', baseSeq: 4, patch: { hull: 2, flag: 'blue' } })
  expect(both.unset).toEqual(['sail', 'crew'])
})

it('applies a batch all or none, and passes over an op that landed before', () => {
  let rows = new Map([
    ['u', unit()],
    ['v', { ...unit(), body: { id: 'v', name: 'Tern', hull: 1 } }]
  ])
  const ops = new Map<string, { id: string; unitId: string; seq: number | null }>()
  const submit = (batch: OpInput[]) =>
    applyBatch<string>(
      {
        op: id => ops.get(id) ?? null,
        unitOf: id => rows.get(id) as Unit,
        put: (id, next, done) => {
          rows.set(id, next as Unit<'ship'>)
          ops.set(done.id, done)
        },
        transaction: work => {
          const was = new Map(rows)
          try {
            return work()
          } catch (error) {
            rows = was
            throw error
          }
        }
      },
      applyOp as never,
      'ana',
      batch,
      each => each.unitId
    )
  const give = op({ hull: 2 }, 4, 'give')
  const take = { ...op({ hull: 2 }, 4, 'take'), unitId: 'v' }
  expect(submit([give, { ...take, patch: { name: 0 } }])).toMatchObject({ ok: false, opId: 'take' })
  expect(rows.get('u')?.body.hull).toBe(3)
  ops.clear()
  expect(submit([give, take])).toMatchObject({ ok: true, fresh: ['give', 'take'] })
  expect(submit([give, take])).toMatchObject({ ok: true, fresh: [] })
  expect(rows.get('u')?.headSeq).toBe(5)
  expect(() => submit([{ ...give, unitId: 'v' }])).toThrow(OpOfAnother)
})
