import { beforeEach, expect, it } from 'bun:test'
import { FOR_ACCOUNT } from '../src/wire'
import { type Item, server } from './devices'

let account: ReturnType<typeof server>
const op = (
  patch: Record<string, unknown>,
  baseSeq: number | null,
  id: string = crypto.randomUUID()
) => ({
  id,
  unitId: 'item-a',
  baseSeq,
  at: 5,
  kind: 'manual',
  source: 'page',
  patch
})
const post = async (ops: unknown[], who = 'ana', headers: Record<string, string> = {}) => {
  const res = await account.call(
    '/api/items/',
    { method: 'POST', body: JSON.stringify({ ops }), headers },
    who
  )
  return { status: res.status, item: ((await res.json()) as { items?: Item[] }).items?.[0] }
}
const whole = { id: 'item-a', notes: 'one', hp: 0 }

beforeEach(() => {
  account = server()
})

it('makes an item from its first op, and stamps each save later than the one before', async () => {
  const made = await post([op(whole, null)])
  expect(made.item).toMatchObject(whole)
  const next = await post([op({ hp: 1 }, made.item?.updatedAt ?? 0)])
  expect(next.item?.updatedAt).toBeGreaterThan(made.item?.updatedAt ?? 0)
  const row = account.db.sqlite.query('select updated_at from items').get()
  expect(row).toEqual({ updated_at: next.item?.updatedAt })
})

it('answers an op made on an older copy with the newer one, and writes nothing', async () => {
  const { item } = await post([op(whole, null)])
  await post([op({ hp: 1 }, item?.updatedAt ?? 0)])
  const late = await post([op({ notes: 'late' }, item?.updatedAt ?? 0)])
  expect(late).toMatchObject({ status: 412, item: { hp: 1, notes: 'one' } })
  expect(account.ops()).toHaveLength(2)
})

it('counts an op sent twice once, whatever was saved since', async () => {
  const { item } = await post([op(whole, null)])
  const again = op({ hp: 1 }, item?.updatedAt ?? 0)
  const landed = await post([again])
  await post([op({ hp: 2 }, landed.item?.updatedAt ?? 0)])
  expect(await post([again])).toMatchObject({ status: 200, item: { hp: 2 } })
  expect(account.ops()).toHaveLength(3)
})

it('lets one of two saves in the same moment through, and tells the other', async () => {
  const { item } = await post([op(whole, null)])
  const on = item?.updatedAt ?? 0
  const two = await Promise.all([post([op({ hp: 1 }, on)]), post([op({ hp: 2 }, on)])])
  expect(two.map(each => each.status).sort()).toEqual([200, 412])
  expect(account.ops()).toHaveLength(2)
  const made = await Promise.all(
    ['x', 'y'].map(notes =>
      post([{ ...op({ ...whole, id: 'item-b', notes }, null), unitId: 'item-b' }])
    )
  )
  expect(made.map(each => each.status).sort()).toEqual([200, 412])
})

it('sees a save by a writer that keeps no ops, as the bot and older pages are', async () => {
  const { item } = await post([op(whole, null)])
  const on = item?.updatedAt ?? 0
  account.seed({ ...(item as Item), hp: 9, updatedAt: on + 1 })
  expect(await post([op({ hp: 1 }, on)])).toMatchObject({ status: 412, item: { hp: 9 } })
})

it('keeps each account to its own, and refuses a page that means another', async () => {
  const mine = op(whole, null, 'same-op')
  await post([mine])
  expect((await post([mine], 'bo')).status).toBe(200)
  expect((await post([op({ hp: 3 }, 1)], 'bo', { [FOR_ACCOUNT]: 'ana' })).status).toBe(409)
  const rows = account.db.sqlite.query('select account_id from items order by 1').all()
  expect(rows).toEqual([{ account_id: 'ana' }, { account_id: 'bo' }])
})

it('refuses what is not an edit, one too many, and an edit of one it does not have', async () => {
  expect((await post([])).status).toBe(400)
  expect((await post([{ ...op(whole, null), patch: 'x' }])).status).toBe(400)
  expect((await post([op({ ...whole, id: 'other' }, null)])).status).toBe(400)
  expect((await post([op({ hp: 1 }, 7)])).status).toBe(404)
  for (let n = 0; n < 5; n++) {
    const id = `item-${n}`
    await post([{ ...op({ ...whole, id }, null), unitId: id }])
  }
  expect((await post([op(whole, null)])).status).toBe(422)
})

it('keeps what the site keeps its own way, and tells it of each save and delete', async () => {
  const told: string[] = []
  account = server({
    keep: (_, body) => ({ ...body, notes: 'fixed' }),
    saved: async (_, before, after) =>
      void told.push(`${before ? 'over' : 'new'} ${JSON.parse(after).hp}`),
    deleted: async (_, before) => void told.push(`gone ${JSON.parse(before ?? '{}').hp}`)
  })
  const { item } = await post([op(whole, null)])
  expect(item?.notes).toBe('fixed')
  await post([op({ hp: 1 }, item?.updatedAt ?? 0)])
  await account.call('/api/items/item-a/', { method: 'DELETE' }, 'ana')
  expect(told).toEqual(['new 0', 'over 1', 'gone 1'])
  expect((await post([op(whole, null)])).status).toBe(410)
})

it('keeps the log of one item to its size, newest first', async () => {
  account = server({ maxBytes: 400_000 })
  let on = (await post([op(whole, null)])).item?.updatedAt ?? 0
  for (let n = 0; n < 5; n++)
    on = (await post([op({ notes: `${n}`.repeat(300_000) }, on)])).item?.updatedAt ?? 0
  const kept = account.ops().map(each => JSON.parse(each.patch as string).notes[0])
  expect(kept).toEqual(['3', '4'])
})

it('answers a save that landed as saved, though what the site does after it failed', async () => {
  const { error } = console
  console.error = () => {}
  account = server({ saved: () => Promise.reject(new Error('no')) })
  expect((await post([op(whole, null)])).status).toBe(200)
  console.error = error
  expect(account.item()).toMatchObject(whole)
})
