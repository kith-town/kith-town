import { afterAll, afterEach, beforeEach, expect, it } from 'bun:test'
import { closePages, type Device, device, type Item, server, until } from './devices'

const names = ['window', 'localStorage', 'document', 'fetch', 'setTimeout'] as const
const real = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
afterAll(() => {
  for (const [name, descriptor] of real)
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else Reflect.deleteProperty(globalThis, name)
})

afterEach(closePages)

const first: Item = { id: 'item-a', updatedAt: 10, notes: 'one', hp: 0 }
let account: ReturnType<typeof server>
let phone: Device
let laptop: Device
const LONG = 'The harbour.\nThe baron lies.'

beforeEach(async () => {
  account = server()
  account.seed(first)
  phone = device(account)
  laptop = device(account)
  await phone.open()
  await laptop.open()
  phone.use()
})

it('sends an edit as an op, and keeps in the log what was there before', async () => {
  phone.edit({ hp: 2 })
  await phone.send()
  expect(account.item()).toMatchObject({ hp: 2, notes: 'one' })
  expect(phone.at()?.updatedAt).toBe(account.item()?.updatedAt as number)
  expect(phone.saved().status()).toBe('saved')
  const [op] = account.ops()
  expect(JSON.parse(op?.patch as string)).toMatchObject({ hp: 2 })
  expect(JSON.parse(op?.before as string)).toMatchObject({ hp: 0 })
  expect(phone.storage.has('items.holding.bases')).toBe(false)
})

it('keeps what two devices changed apart, whichever saves last', async () => {
  phone.edit({ hp: 2 })
  await phone.send()
  laptop.use()
  laptop.edit({ notes: 'two' })
  await laptop.send()
  expect(account.item()).toMatchObject({ hp: 2, notes: 'two' })
  expect(laptop.at()).toMatchObject({ hp: 2, notes: 'two' })
  await phone.send()
  expect(phone.at()).toMatchObject({ hp: 2, notes: 'two' })
})

it('does not clash with itself over an edit made while the last is on its way', async () => {
  phone.slow = 20
  phone.edit({ notes: 'two' })
  const sending = phone.send()
  await Bun.sleep(30)
  phone.edit({ notes: 'three' })
  await sending
  await phone.send()
  expect(account.item()?.notes).toBe('three')
  expect(account.ops()).toHaveLength(2)
})

it('counts a save whose answer was lost once, over a reload too', async () => {
  phone.edit({ notes: LONG })
  await phone.send()
  phone.edit({ notes: 'The harbour.\nThe baron lies again.' })
  phone.way = 'lost'
  await phone.send()
  phone.edit({ notes: 'The harbour.\nThe baron tells the truth.' })
  phone.way = 'ok'
  await phone.open()
  await phone.send()
  expect(account.item()?.notes).toBe('The harbour.\nThe baron tells the truth.')
  expect(phone.at()?.notes).toBe('The harbour.\nThe baron tells the truth.')
  expect(phone.saved().kept.unsaved()).toEqual([])
})

it('keeps edits made offline through a reload, and another device’s beside them', async () => {
  phone.way = 'down'
  phone.edit({ notes: 'mine' })
  phone.edit({ hp: 7 })
  await phone.send()
  expect(phone.saved().status()).toBe('failed')
  laptop.use()
  laptop.edit({ tags: ['x'] })
  await laptop.send()
  phone.way = 'ok'
  await phone.open()
  await phone.send()
  expect(account.item()).toMatchObject({ notes: 'mine', hp: 7, tags: ['x'] })
  // Two edits made offline went up as one.
  expect(account.ops().filter(op => JSON.parse(op.patch as string).hp === 7)).toHaveLength(1)
})

it('lets the later edit win what both changed, not the later save, where nobody is asked', async () => {
  phone.way = 'down'
  phone.edit({ hp: 2, notes: 'phone' })
  await phone.send()
  const now = account.item() as Item
  account.seed({ ...now, hp: 8, updatedAt: Date.now() + 5_000 })
  phone.way = 'ok'
  await phone.send()
  expect(account.item()).toMatchObject({ hp: 8, notes: 'phone' })
})

it('sends an item made here whole, once, and one made signed out at the sign-in', async () => {
  phone.edit({ notes: 'new' }, 'item-b')
  phone.way = 'lost'
  await phone.send()
  phone.edit({ hp: 3 }, 'item-b')
  phone.way = 'ok'
  await phone.send()
  expect(account.item('item-b')).toMatchObject({ notes: 'new', hp: 3 })
  phone.signIn(null)
  phone.edit({ notes: 'nobody’s' }, 'item-c')
  expect(phone.saved().status()).toBe('local')
  expect(phone.saved().goesFromAccount('item-a')).toBe(true)
  expect(phone.saved().goesFromAccount('item-c')).toBe(false)
  phone.signIn('ana')
  await phone.idle()
  expect(account.item('item-c')?.notes).toBe('nobody’s')
})

it('keeps an edit a lapsed session left for the same account, and drops it for another', async () => {
  phone.signIn(null)
  phone.edit({ hp: 4 })
  laptop.use()
  laptop.edit({ notes: 'laptop' })
  await laptop.send()
  phone.signIn('ana')
  await phone.idle()
  expect(account.item()).toMatchObject({ hp: 4, notes: 'laptop' })
  phone.signIn(null)
  phone.edit({ hp: 5 })
  phone.signIn('bo')
  await phone.idle()
  expect(phone.list()).toEqual([])
  expect(account.item()?.hp).toBe(4)
})

it('sends what a page before this one left unsent', async () => {
  laptop.use()
  laptop.edit({ hp: 5 })
  await laptop.send()
  const old = { ...first, notes: 'left unsent', updatedAt: 99 }
  phone.set([old])
  phone.storage.set('items.holding', JSON.stringify({ account: 'ana', at: { 'item-a': 10 } }))
  phone.storage.set('items.holding.bases', JSON.stringify({ 'item-a': { from: first, sent: [] } }))
  await phone.open()
  await phone.send()
  expect(account.item()).toMatchObject({ notes: 'left unsent', hp: 5 })
})

it('knows a save of a page before this one whose answer was lost', async () => {
  const landed = { ...first, notes: 'one evening,\nand a', updatedAt: 50 }
  account.seed(landed)
  phone.set([{ ...landed, notes: 'one evening,\nand another', updatedAt: 99 }])
  phone.storage.set('items.holding', JSON.stringify({ account: 'ana', at: { 'item-a': 10 } }))
  const bases = { 'item-a': { from: first, sent: [50] } }
  phone.storage.set('items.holding.bases', JSON.stringify(bases))
  await phone.open()
  await phone.send()
  expect(account.item()?.notes).toBe('one evening,\nand another')
  expect(phone.saved().status()).toBe('saved')
})

it('knows that save though the player edits before the account is reached', async () => {
  phone = device(account, { asks: () => true })
  const landed = { ...first, hp: 3, updatedAt: 50 }
  account.seed(landed)
  phone.set([{ ...landed, updatedAt: 50 }])
  phone.storage.set('items.holding', JSON.stringify({ account: 'ana', at: { 'item-a': 10 } }))
  phone.storage.set(
    'items.holding.bases',
    JSON.stringify({ 'item-a': { from: first, sent: [50] } })
  )
  phone.way = 'down'
  await phone.open()
  phone.edit({ hp: 4 })
  await Bun.sleep(850)
  phone.way = 'ok'
  await phone.send()
  expect(phone.saved().asks()).toEqual([])
  expect(account.item()?.hp).toBe(4)
})

it('sends what a page before this one changed on top of a waiting edit', async () => {
  phone.way = 'down'
  phone.edit({ hp: 5 })
  await phone.idle()
  // It changes the list, and leaves the edit as it is.
  phone.set([{ ...(phone.at() as Item), notes: 'from the old page', updatedAt: Date.now() + 50 }])
  phone.way = 'ok'
  await phone.open()
  await phone.send()
  expect(account.item()).toMatchObject({ hp: 5, notes: 'from the old page' })
})

it('does not undo a waiting edit that this tab’s copy of the list is late for', async () => {
  phone.way = 'down'
  const late = { ...(phone.at() as Item) }
  phone.edit({ hp: 5 })
  await phone.idle()
  phone.set([late])
  phone.way = 'ok'
  await phone.open()
  await phone.send()
  expect(account.item()?.hp).toBe(5)
})

it('does not undo what the edit was put on since with a copy from before that', async () => {
  const now = { ...first, notes: 'theirs', updatedAt: 300 }
  account.seed(now)
  const op = { id: 'op-1', unitId: 'item-a', baseSeq: 300, at: 100, kind: 'manual', source: 'page' }
  phone.storage.set('items.holding', JSON.stringify({ account: 'ana', at: { 'item-a': 300 } }))
  const waits = { from: now, sent: [], ops: [{ op: { ...op, patch: { hp: 5 } }, made: 1 }] }
  phone.storage.set('items.holding.bases', JSON.stringify({ 'item-a': waits }))
  phone.set([{ ...first, hp: 5, updatedAt: 201 }])
  await phone.open()
  await phone.send()
  expect(account.item()).toMatchObject({ hp: 5, notes: 'theirs' })
})

it('leaves storage a page before this one can read', async () => {
  phone.way = 'down'
  phone.edit({ hp: 5 })
  const bases = JSON.parse(phone.storage.get('items.holding.bases') ?? '{}')
  expect(bases['item-a']).toMatchObject({ from: first, sent: [] })
  expect(JSON.parse(phone.storage.get('items.holding') ?? '{}').at['item-a']).toBe(10)
})

it('deletes everywhere, and does not bring one back that went while the list was on its way', async () => {
  phone.slow = 15
  phone.saved().refresh()
  await Bun.sleep(5)
  phone.remove()
  await phone.idle()
  expect(phone.list()).toEqual([])
  expect(account.item()).toBeNull()
  laptop.use()
  laptop.edit({ hp: 9 })
  await laptop.send()
  expect(laptop.list()).toEqual([])
  expect(account.item()).toBeNull()
  expect(account.ops()).toEqual([])
})

it('takes back a delete the account was not told of', async () => {
  const was = phone.at() as Item
  phone.edit({ hp: 3 })
  phone.remove('item-a', true)
  expect(phone.saved().takeBack('item-a')).toBe(true)
  phone.set([{ ...was, hp: 3, updatedAt: was.updatedAt + 1 }])
  await phone.send()
  expect(account.item()?.hp).toBe(3)
})

it('says an item is too large, and saves it once it is shorter', async () => {
  phone.edit({ notes: 'x'.repeat(3_000) })
  await phone.send()
  expect(phone.saved().status()).toBe('tooLarge')
  const { requests } = phone
  await phone.send()
  expect(phone.requests).toBe(requests + 1)
  phone.edit({ notes: 'short' })
  await phone.send()
  expect(phone.saved().status()).toBe('saved')
  expect(account.item()?.notes).toBe('short')
})

it('tries again what the site won’t take yet', async () => {
  let linked = false
  account = server({
    refuseNew: async () => (linked ? null : new Response('{}', { status: 403 }))
  })
  phone = device(account)
  await phone.open()
  phone.edit({ notes: 'x' }, 'item-n')
  await phone.send()
  expect(phone.saved().status()).toBe('notYet')
  linked = true
  await phone.send()
  expect(phone.saved().status()).toBe('saved')
  expect(account.item('item-n')?.notes).toBe('x')
})

it('sends whole what the account has lost', async () => {
  account.db.sqlite.run('delete from items')
  phone.edit({ hp: 6 })
  await phone.send()
  expect(account.item()).toMatchObject({ hp: 6, notes: 'one' })
})

it('takes no older copy over a newer one it has', async () => {
  phone.edit({ hp: 6 })
  await phone.send()
  account.seed(first)
  await phone.send()
  expect(phone.at()?.hp).toBe(6)
})

const both = async (asks: Parameters<typeof device>[1]) => {
  phone = device(account, asks)
  await phone.open()
  phone.way = 'down'
  phone.edit({ hp: 3, notes: 'phone' })
  await phone.send()
  laptop.use()
  laptop.edit({ hp: 5 })
  await laptop.send()
  phone.way = 'ok'
  await phone.send()
}

it('asks about one value both changed, with the account’s standing until then', async () => {
  await both({ asks: () => true })
  expect(account.item()).toMatchObject({ hp: 5, notes: 'phone' })
  const [ask] = phone.saved().asks()
  expect(ask).toMatchObject({ unitId: 'item-a', path: ['hp'], mine: 3, theirs: 5 })
  // It waits over a reload.
  await phone.open()
  phone.saved().answer(phone.saved().asks()[0] as NonNullable<typeof ask>, 'mine')
  expect(phone.saved().asks()).toEqual([])
  await phone.send()
  expect(account.item()).toMatchObject({ hp: 3, notes: 'phone' })
})

it('drops a question the player has gone past, and one answered for the account’s', async () => {
  await both({ asks: () => true })
  const [ask] = phone.saved().asks()
  phone.edit({ hp: 6 })
  expect(phone.saved().asks()).toEqual([])
  phone.saved().answer(ask as NonNullable<typeof ask>, 'mine')
  await phone.send()
  expect(account.item()?.hp).toBe(6)
})

it('never asks of what the site changed by itself, or keeps to itself', async () => {
  await both({ asks: clash => clash.path[0] !== 'hp' })
  expect(phone.saved().asks()).toEqual([])
  expect(account.item()?.notes).toBe('phone')
  phone = device(account, { asks: () => true, isAuto: source => source === 'auto' })
  await phone.open()
  phone.way = 'down'
  phone.edit({ hp: 1 }, 'item-a', 'auto')
  await phone.send()
  laptop.use()
  laptop.edit({ hp: 9 })
  await laptop.send()
  phone.way = 'ok'
  await phone.send()
  expect(phone.saved().asks()).toEqual([])
})

it('uses the site’s own rule for fields that hang together, and asks nothing it settled', async () => {
  await both({
    asks: () => true,
    mergeItem: (base, later, earlier) => ({
      ...later,
      notes: later.notes === base.notes ? earlier.notes : later.notes,
      hp: 8
    })
  })
  expect(account.item()).toMatchObject({ hp: 8, notes: 'phone' })
  expect(phone.saved().asks()).toEqual([])
})

it('removes this browser’s copy at sign-out, and a late answer does not bring it back', async () => {
  phone.slow = 15
  phone.edit({ hp: 2 })
  const sending = phone.send()
  await Bun.sleep(5)
  phone.saved().kept.clear()
  await sending
  expect(phone.list()).toEqual([])
  expect([...phone.storage.keys()]).toEqual([])
})

it('reads nothing again when signing out did not wait for what was still being kept', async () => {
  let kept = () => {}
  const settle = () => new Promise<void>(done => (kept = done))
  phone = device(account, { settle })
  await phone.open()
  const sending = phone.saved().kept.send()
  phone.saved().kept.clear()
  kept()
  await sending
  expect(phone.list()).toEqual([])
})

it('gets past a refused edit once the player shortens it, whatever the site changed meanwhile', async () => {
  phone = device(account, { isAuto: source => source === 'auto' })
  await phone.open()
  phone.edit({ notes: 'x'.repeat(3_000) })
  await phone.send()
  phone.edit({ hp: 1 }, 'item-a', 'auto')
  phone.edit({ notes: 'short' })
  await phone.send()
  expect(account.item()).toMatchObject({ notes: 'short', hp: 1 })
})

it('never brings back a question the player has gone past', async () => {
  await both({ asks: () => true })
  phone.edit({ hp: 6 })
  phone.edit({ hp: 5 })
  expect(phone.saved().asks()).toEqual([])
})

it('keeps asking when the account’s value moves on before the answer', async () => {
  await both({ asks: () => true })
  laptop.use()
  laptop.edit({ hp: 6 })
  await laptop.send()
  await phone.send()
  const [ask] = phone.saved().asks()
  expect(ask).toMatchObject({ mine: 3, theirs: 6 })
  expect(phone.saved().kept.unsaved()).toEqual(['item-a'])
  phone.saved().answer(ask as NonNullable<typeof ask>, 'mine')
  await phone.send()
  expect(account.item()?.hp).toBe(3)
  expect(phone.saved().kept.unsaved()).toEqual([])
})

it('sends against the row’s own number, where another writer left the body’s behind', async () => {
  account.db.sqlite.run('update items set updated_at = 20')
  phone.edit({ hp: 3 })
  await phone.send()
  expect(account.item()?.hp).toBe(3)
  expect(phone.saved().status()).toBe('saved')
})

it('forgets what is kept beside an item deleted elsewhere', async () => {
  const forgotten: string[] = []
  phone = device(account, { forget: id => forgotten.push(id) })
  await phone.open()
  laptop.use()
  laptop.remove()
  await laptop.idle()
  await phone.send()
  expect(phone.list()).toEqual([])
  expect(forgotten).toEqual(['item-a'])
})

it('says why the site will not take one, and sends it once there is room', async () => {
  account = server({ most: 1 })
  account.seed(first)
  phone = device(account)
  await phone.open()
  phone.edit({ notes: 'more' }, 'item-b')
  await phone.send()
  expect(phone.saved().status()).toBe('refused')
  expect(phone.saved().why()).toBe('An account holds 1 items at most')
  phone.remove()
  await phone.idle()
  await phone.send()
  expect(account.item('item-b')?.notes).toBe('more')
  expect(phone.saved().why()).toBeNull()
})

it('puts back an item the site will not delete, and says why', async () => {
  account = server({
    deleting: async () => Response.json({ errorMessage: 'Still in play' }, { status: 422 })
  })
  account.seed(first)
  phone = device(account)
  await phone.open()
  phone.remove()
  await phone.idle()
  expect(phone.at()?.notes).toBe('one')
  expect(phone.saved().status()).toBe('refused')
  expect(phone.saved().why()).toBe('Still in play')
  expect(phone.saved().kept.unsaved()).toEqual([])
})

it('does not put a deleted item back from a list read before the delete landed', async () => {
  account = server({ deleting: () => Bun.sleep(10).then(() => null) })
  account.seed(first)
  phone = device(account)
  await phone.open()
  phone.slow = 40
  phone.remove()
  phone.saved().refresh()
  await Bun.sleep(5)
  // The list was read by now, and the delete answers first.
  phone.slow = 0
  await phone.idle()
  expect(phone.list()).toEqual([])
})

it('weighs each value by when it was changed, not by the last edit beside it', async () => {
  phone.way = 'down'
  phone.edit({ hp: 3 })
  await phone.send()
  const now = account.item() as Item
  const stamp = (phone.at()?.updatedAt as number) + 1
  account.seed({ ...now, hp: 5, updatedAt: stamp })
  await Bun.sleep(5)
  phone.edit({ notes: 'later' })
  phone.way = 'ok'
  await phone.send()
  expect(account.item()).toMatchObject({ hp: 5, notes: 'later' })
})

it('keeps another device’s edit when a delete is undone after a refresh', async () => {
  const was = phone.at() as Item
  phone.remove('item-a', true)
  phone.saved().refresh()
  await phone.idle()
  laptop.use()
  laptop.edit({ notes: 'laptop' })
  await laptop.send()
  phone.use()
  expect(phone.saved().takeBack('item-a')).toBe(true)
  phone.set([was])
  phone.edit({ hp: 4 })
  await phone.send()
  expect(account.item()).toMatchObject({ hp: 4, notes: 'laptop' })
})

it('asks once of a value changed again while the first change was on its way', async () => {
  phone = device(account, { asks: () => true })
  await phone.open()
  laptop.use()
  laptop.edit({ hp: 6 })
  await laptop.send()
  const answer = Promise.withResolvers<void>()
  phone.holdSaves = answer.promise
  phone.use()
  phone.edit({ hp: 4 })
  const sending = phone.send()
  await until(() => phone.posting > 0)
  phone.edit({ hp: 3 })
  answer.resolve()
  await sending
  await phone.send()
  expect(phone.saved().asks()).toHaveLength(1)
  expect(phone.saved().asks()[0]).toMatchObject({ mine: 3, theirs: 6 })
})

it('keeps an edit to a new item whose first save lands after an older list answers', async () => {
  // The device's clock is behind, so only the queue knows that its second edit is the later one.
  account.ahead = Date.now() + 1_000_000
  const line = Promise.withResolvers<void>()
  account.beforePost = () => line.promise
  phone.edit({ notes: 'new' }, 'item-b')
  await until(() => phone.posting > 0)
  const { requests } = phone
  phone.saved().refresh()
  await until(() => phone.requests > requests)
  await Bun.sleep(10)
  phone.edit({ hp: 7 }, 'item-b')
  line.resolve()
  await phone.idle()
  expect(account.item('item-b')).toMatchObject({ notes: 'new', hp: 7 })
})

it('sends what a delete stopped, once the delete is undone', async () => {
  const was = { ...(phone.at() as Item), hp: 2 }
  phone.edit({ hp: 2 })
  const { updatedAt } = phone.at() as Item
  phone.remove('item-a', true)
  expect(phone.saved().takeBack('item-a')).toBe(true)
  phone.set([{ ...was, updatedAt }])
  await phone.idle()
  expect(account.item()?.hp).toBe(2)
  expect(phone.saved().status()).toBe('saved')
})
