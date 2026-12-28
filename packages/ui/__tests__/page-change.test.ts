import { afterEach, beforeEach, expect, test } from 'bun:test'
import { ARRIVAL_SCRIPT, CHANGE_MS, changePage, PAGE_HELD, pageDrawn } from '../src/page-change'

const WAITS = '[data-waiting="held"]'
const root = document.documentElement
const held = () => root.hasAttribute(PAGE_HELD)
const later = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const start = document.startViewTransition

beforeEach(() => {
  // What a browser does with an update: runs it, then has no reason to fail.
  document.startViewTransition = ((update: () => Promise<void>) => {
    const updateCallbackDone = update()
    return { updateCallbackDone, ready: updateCallbackDone, finished: updateCallbackDone }
  }) as unknown as typeof document.startViewTransition
})

afterEach(() => {
  document.startViewTransition = start
  document.body.replaceChildren()
  root.removeAttribute(PAGE_HELD)
})

const draw = (html: string) => async () => {
  document.body.innerHTML = html
}

test('the page left goes at once when the new one is whole', async () => {
  await changePage(draw('<main>Whole</main>'), WAITS)
  expect(held()).toBe(true)
  await later(100)
  expect(held()).toBe(false)
})

test('the page left stays until the new one’s answers are in', async () => {
  await changePage(draw('<main data-waiting="held"></main>'), WAITS)
  await later(120)
  expect(held()).toBe(true)
  document.querySelector('main')?.removeAttribute('data-waiting')
  await later(100)
  expect(held()).toBe(false)
})

test('a slow page shows its wait', async () => {
  await changePage(draw('<main data-waiting="held"></main>'), WAITS)
  await later(CHANGE_MS + 100)
  expect(held()).toBe(false)
})

test('a page change that fails holds nothing, and says so', async () => {
  const failed = changePage(() => Promise.reject(new Error('no page')), WAITS)
  expect(failed).rejects.toThrow('no page')
  await later(100)
  expect(held()).toBe(false)
})

test('without view transitions the page just changes', async () => {
  document.startViewTransition = undefined as unknown as typeof document.startViewTransition
  await changePage(draw('<main>Whole</main>'), WAITS)
  expect([held(), document.body.textContent]).toEqual([false, 'Whole'])
})

test('a page the browser has just swiped back to is only drawn', async () => {
  const now = performance.now
  dispatchEvent(Object.assign(new Event('popstate'), { hasUAVisualTransition: true }))
  await changePage(draw('<main>Back</main>'), WAITS)
  expect(held()).toBe(false)
  // Later changes are changes again.
  performance.now = () => now.call(performance) + 1000
  await changePage(draw('<main>On</main>'), WAITS)
  expect(held()).toBe(true)
  performance.now = now
  await later(100)
})

test('an app that has drawn before the page shows holds the last one for no longer', async () => {
  new Function(ARRIVAL_SCRIPT)()
  pageDrawn(WAITS)
  dispatchEvent(Object.assign(new Event('pagereveal'), { viewTransition: {} }))
  expect(held()).toBe(true)
  await later(100)
  expect(held()).toBe(false)
})

test('an app opened from another page holds it until the app has drawn, once', async () => {
  new Function(ARRIVAL_SCRIPT)()
  const reveal = (viewTransition: unknown) =>
    dispatchEvent(Object.assign(new Event('pagereveal'), { viewTransition }))
  reveal({})
  expect(held()).toBe(true)
  pageDrawn(WAITS)
  await later(100)
  expect(held()).toBe(false)
  reveal({})
  expect(held()).toBe(false)
})
