import { afterEach, beforeEach, expect, test } from 'bun:test'
import type { SessionAfter, StAfterSession } from '../src/kith/after-session'
import '../src/kith/after-session'
import { inviteCode } from '../src/kith/next-step'
import type { StNextStep } from '../src/kith/next-step'

beforeEach(() => localStorage.clear())
afterEach(() => {
  document.body.replaceChildren()
})

const AFTER: SessionAfter = {
  sessionId: 's1',
  startsAt: Date.UTC(2027, 0, 1, 12) / 1000,
  recap: null,
  url: 'https://kith.town/campaigns/c1/sessions#past-s1',
  writeUrl: null,
  dateUrl: null,
  next: null
}
const shown = (element: Element) => [
  ...(element.shadowRoot?.querySelectorAll<HTMLElement>('st-button, a') ?? [])
]
const named = (element: Element, name: string) =>
  shown(element).find(each => each.textContent?.trim() === name)
const names = (element: Element) => shown(element).map(each => each.textContent?.trim())
const text = (element: Element) =>
  (element.shadowRoot?.querySelector('[part="line"], section')?.textContent ?? '')
    .replace(/\s+/g, ' ')
    .trim()

async function after(session: SessionAfter | null) {
  const element = document.createElement('st-after-session') as StAfterSession
  element.session = session
  document.body.append(element)
  await element.updateComplete
  return element
}

test('a GM is asked for what is left, and nothing once it is done', async () => {
  const writeUrl = 'https://kith.town/campaigns/c1/sessions/s1'
  const dateUrl = 'https://kith.town/campaigns/c1/sessions#add-session'
  const both = await after({ ...AFTER, writeUrl, dateUrl })
  expect(names(both)).toEqual(['Write the recap', 'Pick the next date'])
  expect(shown(both).map(each => each.getAttribute('href'))).toEqual([writeUrl, dateUrl])
  expect(names(await after({ ...AFTER, dateUrl }))).toEqual(['Pick the next date'])
  expect(text(await after(AFTER))).toBe('')
  expect(text(await after(null))).toBe('')
})

test('a player has the recap and the next date in one line', async () => {
  const next = Date.UTC(2027, 0, 8, 19) / 1000
  const element = await after({ ...AFTER, recap: { body: 'We won.' }, next })
  expect(text(element)).toMatch(/^Last session: .+ Read the recap\. Next session: .+\.$/)
  expect(shown(element)[0]?.getAttribute('href')).toBe(AFTER.url)
  expect(names(await after({ ...AFTER, next }))).toEqual([])
})

async function step(over: Partial<StNextStep> = {}) {
  const element = document.createElement('st-next-step') as StNextStep
  Object.assign(element, { start: '/new/', join: '/join/', ...over })
  document.body.append(element)
  await element.updateComplete
  return element
}

test('somebody who plays solo is asked no more', async () => {
  const element = await step()
  let told = 0
  element.addEventListener('st-solo', () => told++)
  expect(names(element)).toEqual(['Start a campaign', 'Open an invite link', 'I play solo'])
  named(element, 'I play solo')?.click()
  await element.updateComplete
  expect([told, text(element), text(await step())]).toEqual([1, '', ''])
  // A campaign of their own still has its invite.
  expect(text(await step({ invite: 'https://x.example/join/abcdef/' }))).toContain('Invite your')
})

test('an invite link is opened by its code', async () => {
  const element = await step()
  const codes: string[] = []
  element.addEventListener('st-join', event => {
    event.preventDefault()
    codes.push((event as CustomEvent<{ code: string }>).detail.code)
  })
  named(element, 'Open an invite link')?.click()
  await element.updateComplete
  const input = element.shadowRoot?.querySelector('input') as HTMLInputElement
  input.value = 'nope'
  named(element, 'Open')?.click()
  await element.updateComplete
  expect(text(element)).toContain('That isn’t an invite link.')
  input.value = ' https://kith.town/invite/ab12-cd_34/?x=1 '
  named(element, 'Open')?.click()
  await element.updateComplete
  expect(codes).toEqual(['ab12-cd_34'])
  expect(text(element)).not.toContain('That isn’t')
})

test('Cancel puts the reader back on the button that asked', async () => {
  const element = await step()
  named(element, 'Open an invite link')?.click()
  await element.updateComplete
  named(element, 'Cancel')?.click()
  await element.updateComplete
  await Promise.resolve()
  expect(element.shadowRoot?.activeElement?.textContent).toBe('Open an invite link')
})

test('a code is the last part of a link, or itself', () => {
  expect(inviteCode('duality.town/campaigns/join/abcdef12/')).toBe('abcdef12')
  expect(inviteCode('abcdef12')).toBe('abcdef12')
  for (const not of ['', 'https://kith.town/', 'two words', 'abc'])
    expect(inviteCode(not)).toBeNull()
})
