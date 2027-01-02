import { afterEach, beforeEach, expect, test } from 'bun:test'
import type { StWaiting, Waiting } from '../src/kith/waiting'
import { clearDrafts } from '../src/internal/drafts'
import { KITH_ANSWERED } from '../src/kith/side'
import '../src/kith/waiting'

const TOLD: Waiting = {
  account: 'a1',
  items: [
    {
      id: 'a',
      title: 'Write up Session 3 of Ember',
      campaign: 'Ember',
      at: 2,
      url: 'https://kith.town/inbox#a'
    },
    { id: 'b', title: 'How was it?', campaign: 'Ember', at: 1, url: 'https://kith.town/surveys/b' }
  ],
  edits: [{ id: 'wren', name: 'Wren', at: 50, href: '/characters/wren/' }]
}
const realFetch = globalThis.fetch
let asked: string[]
let told: Waiting

beforeEach(() => {
  sessionStorage.clear()
  asked = []
  told = TOLD
  globalThis.fetch = (async (url: string) => {
    asked.push(url)
    return Response.json(told)
  }) as unknown as typeof fetch
})
afterEach(() => {
  document.body.replaceChildren()
  globalThis.fetch = realFetch
})

async function waiting(over: Partial<StWaiting> = {}) {
  const element = document.createElement('st-waiting') as StWaiting
  Object.assign(element, { src: '/waiting/', account: 'a1', ...over })
  document.body.append(element)
  await settled(element)
  return element
}
async function settled(element: StWaiting) {
  await element.updateComplete
  await new Promise(resolve => setTimeout(resolve, 0))
  await element.updateComplete
}
const count = (element: StWaiting) =>
  element.shadowRoot?.querySelector('[part="count"]')?.textContent ?? null
const links = (element: StWaiting) =>
  [...(element.shadowRoot?.querySelectorAll('a') ?? [])].map(a => [
    a.textContent?.replace(/\s+/g, ' ').trim(),
    a.getAttribute('href')
  ])

test('counts what waits, and lists each where it is answered', async () => {
  const element = await waiting({ runner: 'Mediator' })
  expect(count(element)).toBe('3')
  expect(links(element)).toEqual([
    ['Your Mediator edited Wren', '/characters/wren/'],
    ['Write up Session 3 of Ember', 'https://kith.town/inbox#a'],
    ['How was it?Ember', 'https://kith.town/surveys/b']
  ])
  expect(element.hasAttribute('empty')).toBe(false)
})

test('draws nothing with nothing waiting, and asks nothing for nobody', async () => {
  told = { account: 'a1', items: [], edits: [] }
  const element = await waiting()
  expect([count(element), element.hasAttribute('empty')]).toEqual([null, true])
  asked = []
  expect(count(await waiting({ account: undefined }))).toBeNull()
  expect(asked).toEqual([])
})

test('the next page has the count without asking; another account never does', async () => {
  await waiting()
  expect(count(await waiting())).toBe('3')
  expect(asked).toEqual(['/waiting/'])
  told = { account: 'a1', items: [], edits: [] }
  const other = await waiting({ account: 'a2' })
  expect(count(other)).toBeNull()
  expect(asked).toHaveLength(2)
  other.account = undefined
  await settled(other)
  expect(sessionStorage.length).toBe(0)
})

test('a page opened signed out forgets what the tab kept; one that does not know yet keeps it', async () => {
  await waiting()
  await waiting({ account: undefined })
  expect(sessionStorage.length).toBe(1)
  await waiting({ account: '' })
  expect(sessionStorage.length).toBe(0)
})

test('signing out forgets what the tab kept', async () => {
  const element = await waiting()
  expect(sessionStorage.getItem('st-waiting')).not.toBeNull()
  // An answer still on its way is not kept either.
  window.dispatchEvent(new Event(KITH_ANSWERED))
  clearDrafts()
  await settled(element)
  expect(sessionStorage.getItem('st-waiting')).toBeNull()
  expect(count(element)).toBeNull()
})

test('a session that is over shows nothing of whose it was', async () => {
  const element = await waiting()
  globalThis.fetch = (async () => new Response(null, { status: 401 })) as unknown as typeof fetch
  window.dispatchEvent(new Event(KITH_ANSWERED))
  await settled(element)
  expect(count(element)).toBeNull()
})

test('something answered on the page is counted no more', async () => {
  const element = await waiting()
  told = { account: 'a1', items: [], edits: [] }
  window.dispatchEvent(new Event(KITH_ANSWERED))
  await settled(element)
  expect(count(element)).toBeNull()
})

test('an edit seen on the page is counted no more', async () => {
  let seen = 0
  const element = await waiting({ unseen: ({ at }) => at > seen })
  expect(count(element)).toBe('3')
  seen = 50
  window.dispatchEvent(new Event('st-gm-edits-seen'))
  await settled(element)
  expect(count(element)).toBe('2')
})

test('back from another tab soon after asking, it asks once a little later', async () => {
  const element = await waiting()
  expect(asked).toHaveLength(1)
  const realTimeout = globalThis.setTimeout
  const later: [() => void, number][] = []
  globalThis.setTimeout = ((run: () => void, ms: number) => {
    later.push([run, ms])
    return 0
  }) as unknown as typeof setTimeout
  document.dispatchEvent(new Event('visibilitychange'))
  globalThis.setTimeout = realTimeout
  expect(asked).toHaveLength(1)
  expect(later).toHaveLength(1)
  expect(later[0]![1]).toBeLessThanOrEqual(15_000)
  told = { account: 'a1', items: [], edits: [] }
  later[0]![0]()
  await settled(element)
  expect(asked).toHaveLength(2)
  expect(count(element)).toBeNull()
})

test('signed in as somebody else in another tab, this page shows nothing of theirs', async () => {
  told = { ...TOLD, account: 'b2' }
  const element = await waiting()
  expect(count(element)).toBeNull()
  expect(sessionStorage.getItem('st-waiting')).toBeNull()
})
