import { expect, test } from 'bun:test'
import { fakeKith } from '@kithtown/client/testing'
import { kithSafety, safetyChangeOf } from '@kithtown/worker/kith'

const GM = '1'
const PLAYER = '2'

test('a player reads and adds, and only the GM changes one or takes it off', async () => {
  const { binding, state } = fakeKith()
  state.conduct = { campaign: 'Be kind.', gms: [{ id: GM, name: 'Mira', body: 'Listen.' }] }
  const added = await kithSafety(binding, PLAYER, 'c1', {
    act: 'add',
    kind: 'line',
    body: 'Spiders'
  })
  expect(added).toEqual({
    campaignId: 'c1',
    lines: [{ id: expect.any(String), kind: 'line', body: 'Spiders' }],
    runs: false,
    // A GM's id there is not the page's to have.
    conduct: { campaign: 'Be kind.', gms: [{ name: 'Mira', body: 'Listen.' }] }
  })
  const veil = {
    act: 'change',
    id: added?.lines[0]?.id ?? '',
    kind: 'veil',
    body: 'Big spiders'
  } as const
  await expect(kithSafety(binding, PLAYER, 'c1', veil)).rejects.toMatchObject({ status: 403 })
  expect(await kithSafety(binding, GM, 'c1', veil)).toMatchObject({
    lines: [{ id: veil.id, kind: 'veil', body: 'Big spiders' }]
  })
  const off = { act: 'remove', id: added?.lines[0]?.id ?? '' } as const
  await expect(kithSafety(binding, PLAYER, 'c1', off)).rejects.toMatchObject({
    code: 'kith',
    status: 403
  })
  expect(await kithSafety(binding, GM, 'c1', off)).toMatchObject({ lines: [], runs: true })
})

test('somebody not in the campaign has none of it', async () => {
  await expect(kithSafety(fakeKith().binding, '9', 'c1')).rejects.toMatchObject({
    code: 'kith',
    status: 404
  })
})

test('not linked, unbound and away each say so', async () => {
  const { binding, state } = fakeKith()
  state.up = false
  await expect(kithSafety(binding, PLAYER, null)).rejects.toMatchObject({ code: 'notLinked' })
  await expect(kithSafety(undefined, PLAYER, 'c1')).rejects.toMatchObject({ code: 'unreachable' })
  await expect(kithSafety(binding, PLAYER, 'c1')).rejects.toMatchObject({ code: 'unreachable' })
})

test('a change Kith took is not a refusal when it can’t be read back', async () => {
  const { binding, state } = fakeKith()
  const flaky = {
    fetch: (request: Request) => {
      if (request.method === 'GET') return Promise.reject(new Error('away'))
      return binding.fetch(request)
    }
  }
  const change = { act: 'suggest', body: 'More boats', anonymous: true } as const
  expect(await kithSafety(flaky, PLAYER, 'c1', change)).toBeNull()
  expect(state.suggestions).toEqual([{ viewer: null, body: 'More boats' }])
})

test('a change is checked before it is sent', () => {
  expect(safetyChangeOf({ act: 'add', kind: 'veil', body: ' Fire ' })).toEqual({
    act: 'add',
    kind: 'veil',
    body: 'Fire'
  })
  // Unsaid, a suggestion is anonymous.
  expect(safetyChangeOf({ act: 'suggest', body: 'x' })).toEqual({
    act: 'suggest',
    body: 'x',
    anonymous: true
  })
  for (const bad of [
    null,
    {},
    { act: 'add', kind: 'other', body: 'x' },
    { act: 'add', kind: 'line', body: ' ' },
    { act: 'add', kind: 'line', body: 'x'.repeat(201) },
    { act: 'change', id: '../stop', kind: 'line', body: 'x' },
    { act: 'change', id: 'l1', kind: 'line', body: ' ' },
    { act: 'remove', id: '../stop' },
    { act: 'suggest', body: 'x'.repeat(2001) }
  ])
    expect(safetyChangeOf(bad)).toBeNull()
})
