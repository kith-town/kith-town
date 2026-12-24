import { afterEach, expect, test } from 'bun:test'
import type { CampaignSafety, SafetyChange, StSafety } from '../src/kith/safety'
import '../src/kith/safety'

afterEach(() => {
  document.body.replaceChildren()
})

const KEPT: CampaignSafety = {
  campaignId: 'c1',
  runs: false,
  lines: [
    { id: 'l1', kind: 'line', body: 'Spiders' },
    { id: 'l2', kind: 'veil', body: 'Wounds' }
  ],
  conduct: { campaign: null, gms: [] }
}

const settled = async (element: StSafety): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1) {
    await Promise.resolve()
    await element.updateComplete
  }
}

/** The element with a Kith.town that answers `answers` in turn, the last one ever after. */
async function mount(
  answers: readonly (CampaignSafety | null | Error)[],
  attributes = ''
): Promise<{ element: StSafety; sent: (SafetyChange | null)[] }> {
  document.body.innerHTML = `<st-safety ${attributes}></st-safety>`
  const element = document.body.firstElementChild as StSafety
  const sent: (SafetyChange | null)[] = []
  element.send = async change => {
    const answer = answers[Math.min(sent.length, answers.length - 1)]
    sent.push(change)
    if (answer instanceof Error) throw answer
    return answer ?? null
  }
  await settled(element)
  return { element, sent }
}

const shadow = (element: StSafety): ShadowRoot => {
  if (!element.shadowRoot) throw new Error('not drawn')
  return element.shadowRoot
}
const words = (element: StSafety): string =>
  [...shadow(element).querySelectorAll('section')]
    .map(section => section.textContent)
    .join(' ')
    .replace(/\s+/g, ' ')
const button = (element: StSafety, label: string): HTMLElement => {
  const found = [...shadow(element).querySelectorAll<HTMLElement>('st-button')].find(
    one => (one.getAttribute('label') ?? one.textContent?.trim()) === label
  )
  if (!found) throw new Error(`no ${label}`)
  return found
}
const form = (element: StSafety, field: string): HTMLFormElement => {
  const found = shadow(element).querySelector(field)?.closest('form')
  if (!found) throw new Error(`no form of ${field}`)
  return found
}
const fill = (element: StSafety, field: string, value: string): void => {
  const found = shadow(element).querySelector<HTMLInputElement>(field)
  if (!found) throw new Error(`no ${field}`)
  found.value = value
}
const send = (at: HTMLFormElement): boolean =>
  at.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))

test('a player reads the lists and may add to them, but not take one off', async () => {
  const { element, sent } = await mount([KEPT])
  expect(sent).toEqual([null])
  expect(words(element)).toContain('Spiders')
  expect(words(element)).toContain('Wounds')
  expect(() => button(element, 'Remove Spiders')).toThrow()
  // No code of conduct written: nothing about one.
  expect(words(element)).not.toContain('Code of conduct')
})

test('adding a veil sends it, shows the new list and says so', async () => {
  const more = {
    ...KEPT,
    lines: [...KEPT.lines, { id: 'l3', kind: 'veil', body: 'Fire' } as const]
  }
  const { element, sent } = await mount([KEPT, more])
  button(element, 'Add a line or a veil').click()
  await settled(element)
  fill(element, '#subject', '  Fire ')
  const veil = shadow(element).querySelector<HTMLInputElement>('input[value="veil"]')
  if (veil) veil.checked = true
  send(form(element, '#subject'))
  await settled(element)
  expect(sent.at(-1)).toEqual({ act: 'add', kind: 'veil', body: 'Fire' })
  expect(words(element)).toContain('Added to the veils.')
  expect(words(element)).toContain('Fire')
})

test('a line that was not taken keeps the words, and says why', async () => {
  const { element } = await mount([KEPT, new Error('The list is full.')])
  button(element, 'Add a line or a veil').click()
  await settled(element)
  fill(element, '#subject', 'Fire')
  send(form(element, '#subject'))
  await settled(element)
  expect(shadow(element).querySelector('[role="alert"]')?.textContent).toBe('The list is full.')
  expect(shadow(element).querySelector<HTMLInputElement>('#subject')?.value).toBe('Fire')
  expect(words(element)).not.toContain('Added')
})

test('its GM takes one off, and has no suggestion box of their own', async () => {
  const gm = { ...KEPT, runs: true }
  const { element, sent } = await mount([gm, { ...gm, lines: [] }], 'runs runner="Mediator"')
  expect(words(element)).not.toContain('Suggestion box')
  button(element, 'Remove Spiders').click()
  await settled(element)
  expect(sent.at(-1)).toEqual({ act: 'remove', id: 'l1' })
  expect(words(element)).toContain('Removed “Spiders”.')
})

test('a suggestion has no name on it unless they say so', async () => {
  const { element, sent } = await mount([KEPT])
  fill(element, 'textarea', 'More boats')
  send(form(element, 'textarea'))
  await settled(element)
  expect(sent.at(-1)).toEqual({ act: 'suggest', body: 'More boats', anonymous: true })
  expect(words(element)).toContain('Sent to your GM, with no name on it.')
  // Ready for another, and the box still says what the next one will do.
  const sheet = form(element, 'textarea')
  expect(sheet.querySelector('textarea')?.value).toBe('')
  expect(sheet.querySelector<HTMLInputElement>('input[type=checkbox]')?.checked).toBe(true)
})

test('taken but not read back, a change is still a success, and is read again', async () => {
  const { element, sent } = await mount([KEPT, null, KEPT])
  fill(element, 'textarea', 'More boats')
  send(form(element, 'textarea'))
  await settled(element)
  expect(words(element)).toContain('Sent to your GM')
  expect(sent).toHaveLength(3)
  expect(words(element)).toContain('Spiders')
})

test('Kith.town away says why, and tries again', async () => {
  const { element } = await mount([new Error('Kith.town is away.'), KEPT])
  // What the sign does is said whatever Kith.town answers.
  expect(words(element)).toContain('Press the red button')
  expect(words(element)).toContain('Kith.town is away.')
  button(element, 'Try again').click()
  await settled(element)
  expect(words(element)).toContain('Spiders')
})

test('a campaign Kith.town doesn’t have says so', async () => {
  const { element } = await mount([null])
  expect(words(element)).toContain('this campaign isn’t there yet')
})

test('a code of conduct is drawn from its Markdown, and nothing in it is HTML', async () => {
  const body =
    '# Us\n\n- **Be** kind\n\n<img src=x> [ok](https://a.example) [no](javascript:alert(1))'
  const { element } = await mount([
    { ...KEPT, conduct: { campaign: body, gms: [{ name: 'Mira', body: 'Hi' }] } }
  ])
  const drawn = shadow(element).querySelector('.prose')
  expect(drawn?.querySelector('h4')?.textContent).toBe('Us')
  expect(drawn?.querySelector('li strong')?.textContent).toBe('Be')
  expect(drawn?.querySelector('img')).toBeNull()
  expect([...(drawn?.querySelectorAll('a') ?? [])].map(a => a.getAttribute('href'))).toEqual([
    'https://a.example'
  ])
  expect(words(element)).toContain('From Mira, for every campaign they run')
})

test('the cards are in two stacks of about the same height, for a player and for their GM', async () => {
  const stacks = async (kept: CampaignSafety, attributes = ''): Promise<string[][]> => {
    const { element } = await mount([kept], attributes)
    return [...shadow(element).querySelectorAll('.stack')].map(stack =>
      [...stack.querySelectorAll('h2')].map(heading => heading.id)
    )
  }
  const kept = { ...KEPT, conduct: { campaign: 'Be kind.', gms: [] } }
  expect(await stacks(kept)).toEqual([
    ['sign', 'lines'],
    ['conduct', 'box']
  ])
  expect(await stacks({ ...kept, runs: true }, 'runs')).toEqual([['sign', 'conduct'], ['lines']])
})
