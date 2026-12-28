import { afterEach, expect, test } from 'bun:test'
import { countViews } from '../src/usage/browser'

const real = { document: globalThis.document, navigator: globalThis.navigator }
afterEach(() => {
  Object.defineProperty(globalThis, 'document', { value: real.document, configurable: true })
  Object.defineProperty(globalThis, 'navigator', { value: real.navigator, configurable: true })
})

test('a page drawn ahead of a click counts once, when it is opened', () => {
  const page = Object.assign(new EventTarget(), { prerendering: true })
  let sent = 0
  Object.defineProperty(globalThis, 'document', { value: page, configurable: true })
  Object.defineProperty(globalThis, 'navigator', {
    value: { sendBeacon: () => ++sent > 0 },
    configurable: true
  })
  const stop = countViews()
  expect(sent).toBe(0)
  page.prerendering = false
  page.dispatchEvent(new Event('prerenderingchange'))
  page.dispatchEvent(new Event('astro:page-load'))
  expect(sent).toBe(1)
  stop()
})
