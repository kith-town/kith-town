/** A site with a link and a store of its own: edits set aside, questions kept as such, named copies. */
import { beforeEach, expect, it } from 'bun:test'
import { type Aligned, madeAgain } from '../src/meet'
import { type Body, createApplyOp, fieldsOf, type OpInput, patched, type Unit } from '../src/op'
import { type Answer, createQueue, type Queue, type QueueOptions, type Waiting } from '../src/queue'

/** A ship whose guns are a list of names, with wear kept by each gun's name and place: `laser#2`. */
const ship: Body = { id: 'ship', name: 'Gull', hull: 9, guns: ['laser', 'laser'], wear: {} }

let account: Unit
let held: Waiting[]
let landed: string[]
let renamed: [string, string][]
let queue: Queue
let ids = 0
let declines: (op: OpInput) => boolean

const applyOp = createApplyOp({ parse: (_, body) => ({ ok: true, body }) })

async function send(op: OpInput): Promise<Answer> {
  if (declines(op)) return { is: 'declined', why: 'Ask the captain.' }
  const result = applyOp(account, op)
  const unit = () => ({ id: 'ship', seq: account.headSeq, body: account.body, at: 50 })
  if (!result.ok) return { is: 'conflict', unit: unit() }
  account = result.unit
  landed.push(...fieldsOf(op))
  return { is: 'applied', unit: unit() }
}

const open = (more: Partial<QueueOptions> = {}) =>
  createQueue({
    store: {
      read: () => held,
      write: (id, next) => {
        held = [...held.filter(w => w.op.unitId !== id), ...next]
      }
    },
    send,
    settled: () => {},
    asksAside: true,
    renamed: (from, to) => renamed.push([from, to]),
    newId: () => `again-${++ids}`,
    ...more
  })

const edit = (patch: Body, at = 100, baseSeq = 0): OpInput => ({
  id: `op-${++ids}`,
  unitId: 'ship',
  baseSeq,
  at,
  kind: 'hand',
  source: 'sheet',
  patch
})

/** Another screen's edit lands. */
const theirs = (patch: Body) => {
  const result = applyOp(account, edit(patch, 50, account.headSeq))
  if (result.ok) account = result.unit
}

beforeEach(() => {
  account = { kind: 'ship', body: ship, headSeq: 0, fieldSeqs: {} }
  held = []
  landed = []
  renamed = []
  ids = 0
  declines = () => false
  queue = open()
})

it('sets a declined edit aside with why, and carries on with the ones after it', async () => {
  declines = op => 'hull' in op.patch
  const first = edit({ hull: 1 })
  queue.add(first, ship, true)
  queue.add(edit({ name: 'Tern' }), patched(ship, first))
  await queue.flush('ship')
  expect(account.body).toMatchObject({ hull: 9, name: 'Tern' })
  expect(queue.waiting()).toEqual([])
  expect(queue.aside('ship')).toMatchObject([
    { op: { id: first.id }, aside: { why: 'Ask the captain.' } }
  ])
  // It is the player's now: no later edit folds into it, and none sends it.
  queue.add(edit({ hull: 2 }), ship)
  expect(queue.waiting()).toHaveLength(1)
  queue.drop(first.id)
  expect(queue.aside()).toEqual([])
  expect(queue.waiting()).toHaveLength(1)
})

it('keeps a question in the store as the player’s own edit, one for each value', async () => {
  theirs({ hull: 5 })
  queue.add(edit({ hull: 3, name: 'Tern' }), ship)
  await queue.flush('ship')
  expect(account.body).toMatchObject({ hull: 5, name: 'Tern' })
  expect(queue.aside()).toMatchObject([
    {
      op: { id: 'ask:ship:hull', patch: { hull: 3 } },
      was: { hull: 5, name: 'Tern' },
      aside: { ask: { path: ['hull'], mine: 3, theirs: 5 } }
    }
  ])

  theirs({ hull: 6 })
  held.push({ op: edit({ hull: 2 }, 100, 1), was: { ...ship, hull: 5 }, made: 9 })
  await queue.flush('ship')
  expect(queue.aside().map(w => w.op.patch)).toEqual([{ hull: 2 }])
  expect(account.body.hull).toBe(6)
})

it('drops a question once the player changes that value again, not another', async () => {
  theirs({ hull: 5 })
  queue.add(edit({ hull: 3 }), ship)
  await queue.flush('ship')
  queue.add(edit({ name: 'Tern' }, 100, 1), account.body)
  expect(queue.aside()).toHaveLength(1)
  queue.overtake(edit({ hull: 7 }, 100, 1), account.body)
  expect(queue.aside()).toEqual([])
})

it('goes by the keeper’s own time where the body has none', async () => {
  queue = open({ asks: () => false })
  theirs({ hull: 5 })
  queue.add(edit({ hull: 3 }, 40), ship)
  await queue.flush('ship')
  expect(account.body.hull).toBe(5)
  queue.add(edit({ hull: 4 }, 60), ship)
  await queue.flush('ship')
  expect(account.body.hull).toBe(4)
})

it('tells of every new id an edit goes on under', async () => {
  const [one, two] = [edit({ hull: 3 }), edit({ name: 'Tern' })]
  queue.add(one, ship)
  queue.add(two, ship)
  theirs({ name: 'Auk' })
  await queue.flush('ship')
  expect(renamed[0]).toEqual([one.id, two.id])
  expect(renamed[1]?.[0]).toBe(two.id)
})

it('leaves the edits behind one alone where the keeper answers without the unit', async () => {
  queue = open({
    send: async op => {
      const answer = await send(op)
      return answer.is === 'applied' ? { is: 'applied' } : answer
    }
  })
  queue.add(edit({ hull: 3 }), ship, true)
  queue.add(edit({ name: 'Tern' }), { ...ship, hull: 3 })
  await queue.flush('ship')
  expect(account.body).toMatchObject({ hull: 3, name: 'Tern' })
})

/** Guns as entries named by the place they had in `base`, so that one keeps its name as others go. */
function align(base: Body, mine: Body, theirs: Body): Aligned {
  type Gun = { id: string; gun: string; wear?: unknown }
  const named = (body: Body): Gun[] => {
    const seen: Record<string, number> = {}
    return (body.guns as string[]).map(gun => {
      seen[gun] = (seen[gun] ?? 0) + 1
      const id = seen[gun] > 1 ? `${gun}#${seen[gun]}` : gun
      return { id, gun, wear: (body.wear as Body)[id] }
    })
  }
  const had = named(base)
  const on = (body: Body): Body => {
    const now = named(body)
    // The one whose wear is gone is the one that came off.
    const left = now.length < had.length ? had.filter(g => now.some(n => n.wear === g.wear)) : now
    const guns = left === now ? now : left.map((g, at) => ({ ...now[at], id: g.id }))
    const { wear: _, ...rest } = body
    return { ...rest, guns }
  }
  return {
    base: on(base),
    mine: on(mine),
    theirs: on(theirs),
    back: body => {
      const guns = body.guns as Gun[]
      const plain = guns.map(({ gun }) => gun)
      const ids = named({ guns: plain, wear: {} }).map(g => g.id)
      const wear = Object.fromEntries(
        guns.flatMap((g, at) => (g.wear === undefined ? [] : [[ids[at], g.wear]]))
      )
      return { ...body, guns: plain, wear }
    }
  }
}

it('merges things named by their place through names that stay put', async () => {
  queue = open({ align })
  const worn = { ...ship, wear: { laser: 1, 'laser#2': 2 } }
  account = { ...account, body: worn }
  // Here the second laser is worn more; there the first came off, and the second is the first now.
  theirs({ guns: ['laser'], wear: { laser: 2 } })
  queue.add(edit({ wear: { laser: 1, 'laser#2': 7 } }), worn)
  await queue.flush('ship')
  expect(account.body).toMatchObject({ guns: ['laser'], wear: { laser: 7 } })
  expect(queue.aside()).toEqual([])
})

it('makes an edit set aside again on the unit as it is now', () => {
  const was = { ...ship, log: [{ id: 'a', text: 'Left' }] }
  const op = edit({ hull: 3, log: [...was.log, { id: 'b', text: 'Storm' }] })
  const now = { ...was, hull: 5, name: 'Auk', log: [] }
  expect(madeAgain({ op, was }, now)).toEqual({
    patch: { hull: 3, log: [{ id: 'b', text: 'Storm' }] },
    unset: []
  })
  expect(madeAgain({ op, was }, patched(was, op))).toEqual({ patch: {}, unset: [] })
})

it('tells what an edit folded into an older one moved, field by field', async () => {
  declines = () => true
  queue.add(edit({ hull: 8 }), { hull: 9 })
  queue.add(edit({ hull: 7, guns: ['laser'] }), { hull: 8, guns: ['laser', 'laser'] })
  expect(queue.waiting()[0]?.was).toEqual({ hull: 9, guns: ['laser', 'laser'] })
  await queue.flush('ship')
  expect(queue.aside()[0]?.was).toEqual({ hull: 9, guns: ['laser', 'laser'] })
  // A field the older one made had nothing before it, whatever the later one found there.
  held = []
  queue.add(edit({ flag: 'red' }), {})
  queue.add(edit({ flag: 'blue', name: 'Tern' }), { flag: 'red', name: 'Gull' })
  expect(queue.waiting()[0]?.was).toEqual({ name: 'Gull' })
})

it('takes a declined change out of the edits made on top of it', async () => {
  const crew = (...ids: string[]) => ids.map(id => ({ id, job: 'hand' }))
  account = { ...account, body: { ...ship, crew: crew('ana') } }
  declines = op => op.source === 'bad'
  const bad = { ...edit({ crew: crew('ana', 'rat'), hull: 1 }), source: 'bad' }
  queue.add(bad, { crew: crew('ana'), hull: 9 }, true)
  queue.add(edit({ crew: [{ id: 'ana', job: 'cook' }, ...crew('rat')] }), {
    crew: crew('ana', 'rat')
  })
  await queue.flush('ship')
  expect(account.body).toMatchObject({ hull: 9, crew: [{ id: 'ana', job: 'cook' }] })
  expect(queue.aside()).toMatchObject([{ op: { id: bad.id }, aside: { why: 'Ask the captain.' } }])
})

it('sets a refused edit aside where one that went out already is behind it', async () => {
  const keeper = send
  const refusing = open({
    send: async op => ('hull' in op.patch ? { is: 'refused', why: 'No.' } : keeper(op))
  })
  refusing.add(edit({ hull: 1 }), { hull: 9 }, true)
  refusing.add(edit({ name: 'Tern' }), { name: 'Gull' }, true)
  await refusing.flush('ship')
  expect(account.body).toMatchObject({ hull: 9, name: 'Tern' })
  expect(refusing.aside()).toMatchObject([{ op: { patch: { hull: 1 } }, aside: { why: 'No.' } }])

  // Or joins later.
  held = []
  refusing.add(edit({ hull: 2 }), { hull: 9 })
  await refusing.flush('ship')
  expect(refusing.waiting()[0]?.refused).toBe('No.')
  refusing.add(edit({ name: 'Auk' }, 100, account.headSeq), { name: 'Tern' }, true)
  await refusing.flush('ship')
  expect(account.body).toMatchObject({ name: 'Auk' })
  expect(refusing.aside()).toHaveLength(1)
})

it('says what a refused edit went on as', async () => {
  const first = edit({ hull: 1 })
  const second = edit({ name: 'Tern' })
  queue = open({
    send: async op => {
      if (op.id !== first.id) return send(op)
      queue.add(second, { name: 'Gull' })
      return { is: 'refused', why: 'Too long.' }
    }
  })
  queue.add(first, { hull: 9 })
  await queue.flush('ship')
  expect(renamed).toEqual([[first.id, second.id]])
  expect(account.body).toMatchObject({ hull: 1, name: 'Tern' })
})

it('merges an edit made before the page knew its copy’s number, and takes nothing else away', async () => {
  theirs({ name: 'Tern' })
  // It waits behind one that went, and so is made on the copy that one left.
  queue.add({ ...edit({ hull: 8 }), baseSeq: null }, { hull: 9 }, true)
  queue.add({ ...edit({ name: 'Swift', hull: 5 }), baseSeq: null }, { name: 'Gull', hull: 8 })
  await queue.flush('ship')
  expect(account.body).toEqual({ ...ship, name: 'Tern', hull: 5 })
  expect(queue.aside()).toMatchObject([{ aside: { ask: { mine: 'Swift', theirs: 'Tern' } } }])
})

it('saves a payment whole or not at all', async () => {
  queue = open({ together: ({ op }) => (op.kind === 'buy' ? 'Changed elsewhere.' : undefined) })
  account = { ...account, body: { ...ship, coins: 5, sails: 1 } }
  theirs({ coins: 4 })
  const buy = { ...edit({ coins: 0, sails: 2 }), kind: 'buy' }
  queue.add(edit({ name: 'Tern' }), { name: 'Gull' })
  queue.add(buy, { coins: 5, sails: 1 })
  // Made on top of it, and its own.
  queue.add(edit({ hull: 8 }), { hull: 9 })
  expect(queue.waiting()).toHaveLength(3)
  await queue.flush('ship')
  expect(account.body).toMatchObject({ coins: 4, sails: 1, name: 'Tern', hull: 8 })
  expect(queue.aside()).toMatchObject([
    { op: { patch: { coins: 0, sails: 2 } }, aside: { why: 'Changed elsewhere.' } }
  ])
  // Beside another's change, it goes.
  theirs({ hull: 3 })
  queue.add({ ...edit({ coins: 2, sails: 3 }, 100, 0), kind: 'buy' }, { coins: 4, sails: 1 })
  await queue.flush('ship')
  expect(account.body).toMatchObject({ coins: 2, sails: 3, hull: 3 })
})

it('keeps an edit made on a copy without the one that waits apart from it, and loses neither', async () => {
  const crew = (...ids: string[]) => ids.map(id => ({ id }))
  account = { ...account, body: { ...ship, crew: [] } }
  queue.add(edit({ crew: crew('ana') }), { crew: [] })
  // The page comes back: the keeper's copy is shown before the edit has gone up.
  theirs({ crew: crew('bo') })
  queue.add(edit({ crew: crew('bo', 'cy') }, 100, account.headSeq), { crew: crew('bo') })
  expect(queue.waiting()).toHaveLength(2)
  await queue.flush('ship')
  expect((account.body.crew as { id: string }[]).map(({ id }) => id).sort()).toEqual([
    'ana',
    'bo',
    'cy'
  ])
  expect(queue.aside()).toEqual([])
})

it('sets a payment aside where another was made of the same coins, or its thing is gone', async () => {
  const start = { ...ship, coins: 5, sails: 1, crew: [{ id: 'ana', rank: 1 }] }
  const buys = [
    // One coin each: the purse reads the same after either.
    [
      { coins: 4, sails: 2 },
      { coins: 4, flags: 1 }
    ],
    [{ coins: 4, crew: [{ id: 'ana', rank: 2 }] }, { crew: [] }]
  ] as const
  for (const [patch, other] of buys) {
    queue = open({ together: () => 'Changed elsewhere.' })
    account = { ...account, body: start }
    const made = edit({ ...patch })
    theirs({ ...other })
    queue.add(made, Object.fromEntries(Object.keys(patch).map(key => [key, start[key as 'crew']])))
    await queue.flush('ship')
    expect(account.body).toEqual({ ...start, ...other })
    expect(queue.aside().at(-1)?.op.patch).toEqual(patch)
    for (const { op } of queue.aside()) queue.drop(op.id)
  }
})
