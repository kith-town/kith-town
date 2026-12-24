import { afterEach, describe, expect, test } from 'bun:test'
import type { FirstStep, StFirstSteps } from '../src/first-steps'
import '../src/first-steps'

const STEPS: readonly FirstStep[] = [
  { id: 'join', label: 'Join', done: true },
  { id: 'character', label: 'Bring a character', href: '/build/', detail: '2 of 4 have one' },
  { id: 'invite', label: 'Invite players' },
  { id: 'start', label: 'Your GM starts it', waits: true }
]

async function mount(steps: readonly FirstStep[]) {
  document.body.innerHTML = '<st-first-steps></st-first-steps>'
  const element = document.querySelector('st-first-steps') as StFirstSteps
  element.steps = steps
  await element.updateComplete
  return { element, root: element.shadowRoot as ShadowRoot }
}

afterEach(() => document.body.replaceChildren())

describe('<st-first-steps>', () => {
  test('links a step to where it is done, and a done one to nowhere', async () => {
    const { root } = await mount(STEPS)
    const [done, link, press, waits] = [...root.querySelectorAll('li')]
    expect(done?.textContent).toContain('Join, done')
    expect(done?.querySelector('a, button')).toBeNull()
    expect(link?.querySelector('a')?.getAttribute('href')).toBe('/build/')
    expect(link?.querySelector('.detail')?.textContent).toBe('2 of 4 have one')
    expect(press?.querySelector('button')).not.toBeNull()
    expect(waits?.querySelector('a, button')).toBeNull()
  })

  test('says which step was pressed', async () => {
    const { element, root } = await mount(STEPS)
    const pressed: string[] = []
    element.addEventListener('st-step', event => {
      pressed.push((event as CustomEvent<{ id: string }>).detail.id)
    })
    root.querySelector('button')?.click()
    expect(pressed).toEqual(['invite'])
  })

  test('goes away once every step is done, and comes back with a new one', async () => {
    const { element, root } = await mount([{ id: 'join', label: 'Join', done: true }])
    expect(root.querySelector('section')).toBeNull()
    expect(element.hasAttribute('finished')).toBe(true)
    element.steps = undefined
    await element.updateComplete
    expect(element.hasAttribute('finished')).toBe(true)
    element.steps = STEPS
    await element.updateComplete
    expect(root.querySelector('section')).not.toBeNull()
    expect(element.hasAttribute('finished')).toBe(false)
  })
})
