import { afterEach, beforeEach, expect, test } from 'bun:test'
import type { StSplit } from '../src/split'
import '../src/split'

const real = window.matchMedia
let wide = true
let tell: (() => void)[] = []

beforeEach(() => {
  wide = true
  tell = []
  window.matchMedia = (() => ({
    get matches() {
      return wide
    },
    addEventListener: (_: string, hear: () => void) => tell.push(hear),
    removeEventListener: (_: string, hear: () => void) => {
      tell = tell.filter(one => one !== hear)
    }
  })) as unknown as typeof window.matchMedia
})
afterEach(() => {
  document.body.replaceChildren()
  window.matchMedia = real
})

async function mount(inner: string): Promise<{ page: StSplit; root: ShadowRoot }> {
  document.body.innerHTML = `<st-split side-label="About weapons">${inner}</st-split>`
  const page = document.body.firstElementChild as StSplit
  await page.updateComplete
  if (page.shadowRoot === null) throw new Error('not drawn')
  return { page, root: page.shadowRoot }
}

const parts = (root: ShadowRoot): (string | null)[] =>
  [...root.querySelectorAll('.halves > [part], .name-row > [part]')]
    .filter(el => !el.hasAttribute('hidden'))
    .map(el => el.getAttribute('part'))
const moreIn = (root: ShadowRoot): string | null | undefined =>
  root.querySelector('slot[name="more"]')?.closest('[part]')?.getAttribute('part')

test('draws the parts it was given, in the order a phone reads them', async () => {
  const { root } = await mount(
    '<h1 slot="head">Weapons</h1><button slot="actions">Add</button><p slot="side">Forty-two</p>' +
      '<nav slot="tabs">Tabs</nav><p>The page</p>'
  )
  expect(parts(root)).toEqual(['head', 'actions', 'tabs', 'side', 'body'])
  expect(root.querySelector('aside')?.getAttribute('aria-label')).toBe('About weapons')
  expect(root.querySelector('main')).toBeNull()
})

test('with nothing beside it, the page has the whole width', async () => {
  const { root } = await mount('<h1 slot="head">Weapons</h1><p>The page</p>')
  expect(parts(root)).toEqual(['head', 'body'])
  expect(root.querySelector('.halves')?.classList.contains('has-side')).toBe(false)
})

test('holds room for a side half still being read, until it comes', async () => {
  const { page, root } = await mount('<h1 slot="head">Weapons</h1><p>The page</p>')
  page.sideWaits = true
  await page.updateComplete
  expect(parts(root)).toEqual(['head', 'side', 'body'])
  expect(root.querySelector('aside')?.getAttribute('aria-busy')).toBe('true')
  page.insertAdjacentHTML('beforeend', '<p slot="side">Forty-two</p>')
  await new Promise(resolve => setTimeout(resolve))
  await page.updateComplete
  expect(root.querySelector('aside')?.hasAttribute('aria-busy')).toBe(false)
})

test('moves `more` after the page in one column, the same element with what was typed', async () => {
  const { page, root } = await mount('<p slot="side">Forty-two</p><input slot="more"><p>Page</p>')
  const input = page.querySelector('input') as HTMLInputElement
  input.value = 'sword'
  expect(moreIn(root)).toBe('side')
  wide = false
  for (const hear of tell) hear()
  await page.updateComplete
  expect(moreIn(root)).toBe('more')
  expect(parts(root)).toEqual(['side', 'body', 'more'])
  expect(page.querySelector('input')).toBe(input)
  expect(input.value).toBe('sword')
})

test('stacked in a narrow place, `more` comes after the page in a wide window too', async () => {
  const { page, root } = await mount('<div slot="more">Filters</div><p>Page</p>')
  expect(parts(root)).toEqual(['side', 'body'])
  page.setAttribute('stacked', '')
  await page.updateComplete
  expect(parts(root)).toEqual(['body', 'more'])
})
