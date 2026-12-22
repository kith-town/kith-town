import { describe, expect, it } from 'bun:test'
import { testDatabase } from '@kithtown/worker/d1/testing'
import { PACK_SHELF_DEFAULTS, packShelf, packShelfSql } from '@kithtown/worker/kith/packs'

function shelfWith(options: Parameters<typeof packShelf>[1] = {}) {
  const db = testDatabase({ sql: [packShelfSql(options)] })
  return { db, shelf: packShelf(db, options) }
}

async function listOne(
  shelf: ReturnType<typeof packShelf>,
  db: ReturnType<typeof testDatabase>,
  id: string,
  over: { ownerId?: string; sharedAt?: number; group?: string } = {}
) {
  await db.batch([
    shelf.list({
      id,
      ownerId: over.ownerId ?? 'maker',
      name: `Pack ${id}`,
      body: { id, playbooks: 3 },
      madeBy: 'Wick',
      sharedAt: over.sharedAt ?? 1,
      group: over.group ?? null
    })
  ])
}

describe('packShelf', () => {
  it('lists newest first and leaves out hidden packs', async () => {
    const { db, shelf } = shelfWith()
    await listOne(shelf, db, 'a', { sharedAt: 1 })
    await listOne(shelf, db, 'b', { sharedAt: 2 })
    expect((await shelf.listed()).map(p => p.id)).toEqual(['b', 'a'])
    expect((await shelf.listed())[0]).toEqual({
      id: 'b',
      body: { id: 'b', playbooks: 3 },
      madeBy: 'Wick',
      sharedAt: 2
    })
    await shelf.setHidden('b', true, 10)
    expect((await shelf.listed()).map(p => p.id)).toEqual(['a'])
  })

  it('reads one group when the shelf has a group column', async () => {
    const { db, shelf } = shelfWith({ group: 'system' })
    await listOne(shelf, db, 'a', { group: 'fitd' })
    await listOne(shelf, db, 'b', { group: 'pbta' })
    expect((await shelf.listed('pbta')).map(p => p.id)).toEqual(['b'])
    expect(() => shelfWith().shelf.listed('x')).toThrow()
  })

  it('takes one report per reader, never the maker’s, never an unlisted pack', async () => {
    const { db, shelf } = shelfWith()
    await listOne(shelf, db, 'a')
    expect(await shelf.report({ id: 'z', reporterId: 'r', reason: 'x' })).toBe('not-listed')
    expect(await shelf.report({ id: 'a', reporterId: 'maker', reason: 'x' })).toBe('own')
    expect(await shelf.report({ id: 'a', reporterId: 'r', reason: '  ' })).toBe('empty')
    expect(await shelf.report({ id: 'a', reporterId: 'r', reason: 'first' }, 1)).toBeNull()
    expect(await shelf.report({ id: 'a', reporterId: 'r', reason: ' copied ' }, 2)).toBeNull()
    expect(await shelf.reportsBy('r')).toEqual([{ reason: 'copied', at: 2 }])
    expect(await shelf.standing('a', 'r')).toEqual({
      listed: true,
      hidden: false,
      reported: true,
      ownerId: 'maker'
    })
    expect(await shelf.standing('a', 'other')).toMatchObject({ reported: false })
    expect(await shelf.standing('z', null)).toEqual({
      listed: false,
      hidden: false,
      reported: false,
      ownerId: null
    })
  })

  it('queues reported packs, and hiding settles their reports and outlives unlisting', async () => {
    const { db, shelf } = shelfWith()
    await listOne(shelf, db, 'a')
    await listOne(shelf, db, 'b')
    await shelf.report({ id: 'a', reporterId: 'r1', reason: 'one' }, 1)
    await shelf.report({ id: 'a', reporterId: 'r2', reason: 'two' }, 2)
    await shelf.report({ id: 'b', reporterId: 'r1', reason: 'three' }, 3)
    const queue = await shelf.queue()
    expect(queue.reported.map(p => [p.id, p.reportCount, p.reasons])).toEqual([
      ['a', 2, ['two', 'one']],
      ['b', 1, ['three']]
    ])
    expect(queue.hidden).toEqual([])

    await shelf.setHidden('a', true, 50)
    await shelf.dismiss('b')
    const after = await shelf.queue()
    expect(after.reported).toEqual([])
    expect(after.hidden).toEqual([
      { id: 'a', name: 'Pack a', madeBy: 'Wick', reportCount: 0, reasons: [], hiddenAt: 50 }
    ])

    await db.batch([shelf.unlist('a', 'maker')])
    await listOne(shelf, db, 'a')
    expect(await shelf.standing('a', null)).toMatchObject({ hidden: true, listed: false })
    await shelf.setHidden('a', false)
    expect(await shelf.standing('a', null)).toMatchObject({ hidden: false, listed: true })
  })

  it('forgets an account: its reports, and its packs with their reports and takedowns', async () => {
    const { db, shelf } = shelfWith()
    await listOne(shelf, db, 'mine', { ownerId: 'gone' })
    await listOne(shelf, db, 'theirs', { ownerId: 'stays' })
    await shelf.report({ id: 'mine', reporterId: 'stays', reason: 'x' })
    await shelf.report({ id: 'theirs', reporterId: 'gone', reason: 'y' })
    await shelf.setHidden('mine', true)
    await listOne(shelf, db, 'old', { ownerId: 'gone' })
    await shelf.setHidden('old', true)
    await db.batch([shelf.unlist('old', 'gone')])
    await db.batch(shelf.forget('gone', ['old']))
    expect((await shelf.listed()).map(p => p.id)).toEqual(['theirs'])
    expect(await shelf.reportsBy('gone')).toEqual([])
    expect(await shelf.reportsBy('stays')).toEqual([])
    expect(await db.all('select * from pack_moderation')).toEqual([])
  })

  it('keeps a site’s older tables under their own names', async () => {
    const options = {
      tables: {
        listings: 'homebrew_patterns',
        reports: 'homebrew_reports',
        moderation: 'homebrew_moderation'
      },
      key: 'app_id',
      group: 'chassis_ref'
    }
    expect(packShelfSql(options)).toContain('create table if not exists homebrew_patterns')
    const { db, shelf } = shelfWith(options)
    await listOne(shelf, db, 'p', { group: 'mule' })
    expect((await shelf.listed('mule')).map(p => p.id)).toEqual(['p'])
    expect(await db.all('select app_id, chassis_ref from homebrew_patterns')).toEqual([
      { app_id: 'p', chassis_ref: 'mule' }
    ])
  })

  it('refuses a report on a hidden pack, and a listing another owner holds', async () => {
    const { db, shelf } = shelfWith()
    await listOne(shelf, db, 'a')
    await shelf.setHidden('a', true)
    expect(await shelf.report({ id: 'a', reporterId: 'r', reason: 'x' })).toBe('not-listed')
    await listOne(shelf, db, 'a', { ownerId: 'thief' })
    expect(await shelf.standing('a', null)).toMatchObject({ ownerId: 'maker' })
    await db.batch([shelf.unlist('a', 'thief'), ...shelf.forget('thief', ['a'])])
    expect(await shelf.standing('a', null)).toMatchObject({ ownerId: 'maker', hidden: true })
  })

  it('refuses a name that is not an SQL identifier', () => {
    expect(() => packShelf(testDatabase(), { tables: { listings: 'x; drop table y' } })).toThrow()
    expect(() => packShelfSql({ group: 'a b' })).toThrow()
    expect(PACK_SHELF_DEFAULTS.key).toBe('pack_id')
  })
})
