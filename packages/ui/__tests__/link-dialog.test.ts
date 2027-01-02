import { afterEach, expect, test } from 'bun:test'
import type { StDialog } from '../src/dialog'
import type { StSelect } from '../src/select'
import type { StLinkDialog } from '../src/kith/link-dialog'
import '../src/kith/link-dialog'

afterEach(() => {
  document.body.replaceChildren()
})

const WORDS =
  'site="Lantern.example" keeps="Your characters." returns="characters go back to their owners"'

async function mount(attributes = ''): Promise<{ element: StLinkDialog; heard: string[] }> {
  document.body.innerHTML = `<st-link-dialog open ${WORDS} ${attributes}></st-link-dialog>`
  const element = document.body.firstElementChild as StLinkDialog
  const heard: string[] = []
  for (const name of ['st-link', 'st-cancel'])
    element.addEventListener(name, () => heard.push(name))
  await element.updateComplete
  return { element, heard }
}

const part = (element: StLinkDialog, name: string): HTMLElement => {
  const found = element.shadowRoot?.querySelector<HTMLElement>(`[part="${name}"]`)
  if (!found) throw new Error(`no ${name}`)
  return found
}
const inner = (element: StLinkDialog): StDialog => {
  const found = element.shadowRoot?.querySelector<StDialog>('st-dialog')
  if (!found) throw new Error('no st-dialog')
  return found
}
const words = (element: Element): string => (element.textContent ?? '').replace(/\s+/g, ' ').trim()

test('says where campaigns are kept and what a deleted Kith.town account takes', async () => {
  const { element } = await mount()
  expect(words(part(element, 'lead'))).toStartWith('You need a Kith.town account linked')
  expect(words(part(element, 'deletion'))).toContain(
    'Campaigns only you run disappear from Lantern.example too. Characters go back to their owners. Sign in to Kith.town again to bring them back.'
  )
})

test('linking asks the site and stays open until the site closes it', async () => {
  const { element, heard } = await mount()
  part(element, 'link').click()
  expect(heard).toEqual(['st-link'])
  expect(element.open).toBe(true)
})

test('while the link is recorded, it can be neither pressed again nor closed', async () => {
  const { element, heard } = await mount('busy')
  part(element, 'link').click()
  part(element, 'cancel').click()
  inner(element).close('escape')
  await element.updateComplete
  expect(heard).toEqual([])
  expect(element.open).toBe(true)
  expect(inner(element).open).toBe(true)
})

test('a site that opens it again as it is cancelled shows it again', async () => {
  const { element } = await mount()
  element.addEventListener('st-cancel', () => {
    element.open = true
  })
  inner(element).close('button')
  await element.updateComplete
  expect(inner(element).open).toBe(true)
})

test('Not now closes it without linking', async () => {
  const { element, heard } = await mount()
  part(element, 'cancel').click()
  expect(heard).toEqual(['st-cancel'])
  expect(element.open).toBe(false)
})

test('signed out, it offers signing in; a failure is said', async () => {
  const { element } = await mount('signed-out error="Try again."')
  expect(words(part(element, 'link'))).toBe('Sign in')
  expect(words(part(element, 'error'))).toBe('Try again.')
})

const TABLES = [
  { campaignId: 'salt-road-1', name: 'The Salt Road' },
  { campaignId: 'low-tide-2', name: 'Low Tide' }
]

const pick = (element: StLinkDialog, value: string): void => {
  const select = element.shadowRoot?.querySelector<StSelect>('st-select')
  if (!select) throw new Error('no st-select')
  select.value = value
  select.dispatchEvent(new Event('change'))
}

test('with tables of theirs to link, it asks which, and hands over the pick or null for a new one', async () => {
  const { element } = await mount()
  expect(element.shadowRoot?.querySelector('st-select')).toBeNull()
  const chosen: unknown[] = []
  element.addEventListener('st-link', event => chosen.push((event as CustomEvent).detail))
  element.tables = TABLES
  await element.updateComplete
  part(element, 'link').click()
  pick(element, 'low-tide-2')
  part(element, 'link').click()
  expect(chosen).toEqual([{ campaignId: null }, { campaignId: 'low-tide-2' }])
  // A framework that drops the prop leaves it undefined: no picker, and nothing thrown.
  Reflect.set(element, 'tables', undefined)
  await element.updateComplete
  expect(element.shadowRoot?.querySelector('st-select')).toBeNull()
  element.tables = TABLES
  // Opened again, it starts from a new one.
  element.open = false
  await element.updateComplete
  element.open = true
  await element.updateComplete
  part(element, 'link').click()
  expect(chosen.at(-1)).toEqual({ campaignId: null })
})

test('linked already, it asks only which table; signed out, it asks for none', async () => {
  const { element } = await mount('linked')
  element.tables = TABLES
  await element.updateComplete
  expect(inner(element).heading).toBe('Start a campaign')
  expect(element.shadowRoot?.querySelector('[part="deletion"]')).toBeNull()
  expect(element.shadowRoot?.querySelector('st-select')).not.toBeNull()
  element.signedOut = true
  await element.updateComplete
  expect(inner(element).heading).toBe('Sign in to start a campaign')
  expect(element.shadowRoot?.querySelector('st-select')).toBeNull()
  expect(element.shadowRoot?.querySelector('[part="deletion"]')).toBeNull()
})

test('with Kith.town away nothing starts: it says to wait, and asks the site to try again', async () => {
  const { element, heard } = await mount('away')
  element.addEventListener('st-retry', () => heard.push('st-retry'))
  element.tables = TABLES
  await element.updateComplete
  expect(words(part(element, 'lead'))).toStartWith('Kith.town is down')
  expect(element.shadowRoot?.querySelector('st-select')).toBeNull()
  expect(words(part(element, 'link'))).toBe('Try again')
  part(element, 'link').click()
  expect(heard).toEqual(['st-retry'])
  expect(element.open).toBe(true)
})

test('a campaign the site already keeps is linked as it is, with no table to pick', async () => {
  const { element, heard } = await mount('existing linked')
  element.tables = TABLES
  await element.updateComplete
  expect(inner(element).heading).toBe('Link this campaign to Kith.town')
  expect(element.shadowRoot?.querySelector('st-select')).toBeNull()
  part(element, 'link').click()
  expect(heard).toEqual(['st-link'])
})
