import { afterEach, beforeEach, expect, it } from 'bun:test'
import { type GmEdit, gmEdited, handleGmEdit, handleSavedList } from '../src/d1'
import { createGmCopy, type GmCopy, readGmEdits } from '../src/gm-copy'
import { database, type Me } from './devices'

type Sheet = {
  id: string
  updatedAt: number
  name: string
  art?: string
  play: { hp: number; notes?: string; gold?: number }
}
const list = { table: 'items', one: 'item', maxBytes: 2_000, most: 5 }
const edit: GmEdit<Me> = {
  gm: 'bo',
  player: { accountId: 'ana' },
  id: 'item-a',
  hidden: [['play', 'notes']],
  locked: ['art']
}
const sheet: Sheet = {
  id: 'item-a',
  updatedAt: 10,
  name: 'Ana’s',
  art: 'a',
  play: { hp: 0, notes: 'secret' }
}

let db: ReturnType<typeof database>
let clock: number
let down: boolean
let serverDate: string | undefined
let copies: GmCopy<Sheet>[]
const realFetch = globalThis.fetch

const call = async (url: string, init?: RequestInit): Promise<Response> => {
  const request = new Request(`https://x.test${url}`, init)
  const answer = url.startsWith('/gm/')
    ? await handleGmEdit(request, db, list, edit, ++clock)
    : await handleSavedList(request, db, { accountId: 'ana' }, list, ++clock)
  return answer ?? new Response('{}', { status: 404 })
}
const body = (): Sheet =>
  JSON.parse((db.sqlite.query('select body from items').get() as { body: string }).body)
const op = (patch: object, baseSeq: number | null, more: object = {}) => ({
  id: crypto.randomUUID(),
  unitId: 'item-a',
  baseSeq,
  at: 5,
  kind: 'manual',
  source: 'page',
  patch,
  ...more
})
const post = async (url: string, ops: unknown[]) => {
  const res = await call(url, { method: 'POST', body: JSON.stringify({ ops }) })
  return { status: res.status, ...((await res.json()) as { items?: Sheet[]; edits?: unknown[] }) }
}
const open = async () => {
  const copy = createGmCopy<Sheet>({ api: '/gm/', id: 'item-a' })
  copies.push(copy)
  await copy.refresh()
  return copy
}
const hp = (to: number) => (s: Sheet) => ({ ...s, play: { ...s.play, hp: to } })

beforeEach(() => {
  db = database()
  clock = 1_000
  down = false
  serverDate = undefined
  copies = []
  db.sqlite.run('insert into items values (?, ?, ?, ?, null)', [
    'ana',
    sheet.id,
    JSON.stringify(sheet),
    sheet.updatedAt
  ])
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (down) throw new TypeError('offline')
    const res = await call(url, init)
    if (serverDate) res.headers.set('date', serverDate)
    return res
  }) as typeof fetch
})
afterEach(() => {
  for (const copy of copies) copy.close()
  globalThis.fetch = realFetch
})

it('saves a GM’s edit to the player’s item, marked as theirs, whatever the page called it', async () => {
  const saved = await post('/gm/', [op({ play: { hp: 3 } }, 10)])
  expect(saved).toMatchObject({ status: 200, items: [{ play: { hp: 3 } }] })
  expect(db.sqlite.query('select author, source, account_id from saved_ops').all()).toEqual([
    { author: 'bo', source: 'gm-edit', account_id: 'ana' }
  ])
  // Its time is the server's, whatever the page said.
  expect(db.sqlite.query('select at from saved_ops').get()).toEqual({ at: clock })
})

it('never shows the GM what the player hides, and never changes it', async () => {
  const shown = (await (await call('/gm/')).json()) as { item: Sheet }
  expect(shown.item.play).toEqual({ hp: 0 })
  const saved = await post('/gm/', [op({ play: { hp: 3, notes: 'mine now' } }, 10)])
  const late = await post('/gm/', [op({ play: { hp: 4 } }, 10)])
  const log = await (await call('/gm/')).text()
  expect(late.status).toBe(412)
  expect(JSON.stringify([saved, late]) + log).not.toMatch(/secret|mine now/)
  expect(body().play).toEqual({ hp: 3, notes: 'secret' })
  for (const bad of [op({ play: 1 }, 10), op({}, 10, { unset: ['play'] })])
    expect((await post('/gm/', [bad])).status).toBe(400)
})

it('refuses a locked field, another item and a new one', async () => {
  expect((await post('/gm/', [op({ art: 'b' }, 10)])).status).toBe(400)
  expect((await post('/gm/', [op({}, 10, { unitId: 'item-b' })])).status).toBe(400)
  db.sqlite.run('delete from items')
  expect((await post('/gm/', [op({ ...sheet }, null)])).status).toBe(404)
})

it('lists an item’s GM edits for its player, and none of the player’s own', async () => {
  const { items } = await post('/gm/', [op({ play: { hp: 3 } }, 10)])
  await post('/api/items/', [
    op({ name: 'New' }, items?.[0]?.updatedAt ?? 0, { source: 'gm-edit' })
  ])
  expect(await readGmEdits('/api/items/', 'item-a')).toMatchObject([
    { field: 'play', before: { hp: 0, notes: 'secret' }, after: { hp: 3 }, source: 'gm-edit' }
  ])
})

it('keeps GM edits in the log however much the player saves', async () => {
  let { items } = await post('/gm/', [op({ play: { hp: 3 } }, 10)])
  for (const more of [1, 2])
    db.sqlite.run(
      `insert into saved_ops select account_id, 'big' || ?1, list, unit_id, seq + ?1, seq, 'ana', at,
         kind, 'page', printf('%.*c', 1100000, 'x'), null, '{}' from saved_ops where source = 'gm-edit'`,
      [more]
    )
  clock += 10
  for (const name of ['b', 'c'])
    ({ items } = await post('/api/items/', [op({ name }, items?.[0]?.updatedAt ?? 0)]))
  expect(db.sqlite.query("select id from saved_ops where id like 'big%'").all()).toEqual([
    { id: 'big2' }
  ])
  expect(await readGmEdits('/api/items/', 'item-a')).toHaveLength(1)
})

it('a GM’s copy sends several quick edits as one, and has the log of it', async () => {
  const copy = await open()
  copy.update(hp(1))
  copy.update(hp(2))
  expect(copy.state()).toMatchObject({ status: 'saving', item: { play: { hp: 2 } } })
  await copy.send()
  expect(copy.state()).toMatchObject({ status: 'saved', item: { play: { hp: 2 } } })
  expect(copy.state().edits).toHaveLength(1)
  expect(body()).toMatchObject({ play: { hp: 2, notes: 'secret' }, art: 'a' })
})

it('lands beside what the player changed meanwhile', async () => {
  const copy = await open()
  await post('/api/items/', [op({ play: { hp: 0, notes: 'more', gold: 5 } }, 10)])
  copy.update(hp(2))
  await copy.send()
  expect(body().play).toEqual({ hp: 2, notes: 'more', gold: 5 })
  expect(copy.state().item?.play).toEqual({ hp: 2, gold: 5 })
})

it('keeps an edit through a dead line, and a refresh leaves it alone', async () => {
  const copy = await open()
  copy.update(hp(2))
  down = true
  await copy.send()
  expect(copy.state()).toMatchObject({ status: 'failed', item: { play: { hp: 2 } } })
  down = false
  await copy.refresh()
  expect(copy.state().item?.play.hp).toBe(2)
  await copy.send()
  expect(copy.state().status).toBe('saved')
  expect(body().play.hp).toBe(2)
})

it('puts the item back when an edit is refused, and says why; an item that went is gone', async () => {
  const copy = await open()
  copy.update(s => ({ ...s, art: 'b' }))
  await copy.send()
  expect(copy.state()).toMatchObject({ status: 'refused', item: { art: 'a' } })
  expect(copy.state().why).toContain('art')
  await call('/api/items/item-a/', { method: 'DELETE' })
  copy.update(hp(2))
  await copy.send()
  expect(copy.state()).toMatchObject({ status: 'gone', item: null })
})

it('a refusal stays up through the sends behind it and a refresh, until the next edit', async () => {
  const copy = await open()
  copy.update(s => ({ ...s, art: 'b' }))
  const first = copy.send()
  copy.update(hp(2))
  await Promise.all([first, copy.send()])
  expect(copy.state()).toMatchObject({ status: 'refused', item: { art: 'a', play: { hp: 0 } } })
  await post('/api/items/', [op({ name: 'New' }, 10)])
  await copy.refresh()
  expect(copy.state()).toMatchObject({ status: 'refused', item: { name: 'New' } })
  expect(copy.state().why).toContain('art')
  copy.update(hp(2))
  await copy.send()
  expect(copy.state()).toMatchObject({ status: 'saved', item: { play: { hp: 2 } } })
})

it('tries again for a closed page’s last edit, and for a first read that failed', async () => {
  const late = await open()
  late.update(hp(2))
  down = true
  late.close()
  const first = await open()
  expect(first.state()).toMatchObject({ status: 'failed', item: null })
  down = false
  await Bun.sleep(2_300)
  expect(body().play.hp).toBe(2)
  expect(first.state().status).toBe('saved')
})

it('goes by the server’s clock where the GM’s is behind', async () => {
  // The player saves at the server's time, an hour ahead of this page.
  const now = Date.now() + 3_600_000
  serverDate = new Date(now).toUTCString()
  const copy = await open()
  clock = now - 60_000
  await post('/api/items/', [op({ play: { hp: 4, notes: 'secret' } }, 10)])
  copy.update(hp(2))
  await copy.send()
  expect(body().play.hp).toBe(2)
})

it('an account’s items its GM edited lately, by their newest edit', async () => {
  const mine = await post('/api/items/', [op({ name: 'Mine' }, 10)])
  expect(await gmEdited(db, 'ana', clock)).toEqual([])
  const seq = mine.items?.[0]?.updatedAt ?? null
  const gm = await post('/gm/', [op({ play: { hp: 2 } }, seq)])
  const next = await post('/gm/', [op({ play: { hp: 3 } }, gm.items?.[0]?.updatedAt ?? null)])
  const kept = await post('/gm/', [op({ updatedAt: 5 }, next.items?.[0]?.updatedAt ?? null)])
  expect(kept.items).toHaveLength(1)
  const [last] = await readGmEdits('/api/items/', 'item-a')
  expect(await gmEdited(db, 'ana', clock)).toEqual([{ list: 'items', id: 'item-a', at: last!.ts }])
  expect(await gmEdited(db, 'bo', clock)).toEqual([])
  expect(await gmEdited(db, 'ana', clock + 31 * 24 * 60 * 60_000)).toEqual([])
})
