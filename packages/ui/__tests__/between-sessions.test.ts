import { afterEach, expect, test } from 'bun:test'
import type { CampaignHearing, HearBy, StHearHow } from '../src/kith/hear-how'
import '../src/kith/hear-how'
import type { RollRow, StRollList } from '../src/roll-list'
import '../src/roll-list'
import '../src/gm-edits'
import type { StGmEdits } from '../src/gm-edits'

afterEach(() => {
  document.body.replaceChildren()
})

const settle = async (element: StHearHow | StRollList | StGmEdits): Promise<void> => {
  for (let turn = 0; turn < 3; turn++) {
    await Promise.resolve()
    await element.updateComplete
  }
}
const words = (element: Element): string =>
  [...(element.shadowRoot?.children ?? [])]
    .filter(each => each.localName !== 'style')
    .map(each => each.textContent ?? '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
const buttons = (element: Element): HTMLElement[] => [
  ...(element.shadowRoot?.querySelectorAll<HTMLElement>('st-button') ?? [])
]
const names = (element: Element): string[] =>
  buttons(element).map(each => (each.textContent ?? '').trim())

const NOBODY: CampaignHearing = { by: null, answered: false, address: null, discord: false }

async function ask(now: CampaignHearing | null, picks?: (by: HearBy) => CampaignHearing) {
  const element = document.createElement('st-hear-how') as StHearHow
  const sent: (HearBy | null)[] = []
  element.send = async by => {
    sent.push(by)
    return by === null || !picks ? now : picks(by)
  }
  document.body.append(element)
  await settle(element)
  return { element, sent }
}

test('asks nobody who has answered, and nobody whose campaign isn’t on Kith.town', async () => {
  expect(words((await ask(null)).element)).toBe('')
  expect(words((await ask({ ...NOBODY, by: 'here', answered: true })).element)).toBe('')
})

test('a pick is sent and its outcome stays; Discord is offered only with one', async () => {
  const { element, sent } = await ask(NOBODY, by => ({ ...NOBODY, by, answered: true }))
  expect(names(element)).toEqual(['Email me', 'Keep it on Kith.town'])
  buttons(element)[1]?.click()
  await settle(element)
  expect(sent).toEqual([null, 'here'])
  expect(words(element)).toContain('It all stays in your Inbox.')
})

test('email with no address asks for one', async () => {
  const { element } = await ask(NOBODY, by => ({ ...NOBODY, by }))
  buttons(element)[0]?.click()
  await settle(element)
  expect(names(element)).toEqual(['Add an email address', 'Keep it on Kith.town'])
  // Added in another tab: read again as they come back.
  let now: CampaignHearing = { ...NOBODY, by: 'email' }
  element.send = async () => now
  await settle(element)
  now = { ...now, address: 'a@example.com', answered: true }
  document.dispatchEvent(new Event('visibilitychange'))
  await settle(element)
  expect(words(element)).toContain('Emails go to a@example.com.')
  expect(names(element)).toEqual([])
})

test('a pick that fails says why and can be made again', async () => {
  const { element } = await ask(NOBODY, () => {
    throw new Error('Kith.town can’t be reached.')
  })
  buttons(element)[0]?.click()
  await settle(element)
  expect(words(element)).toContain('Kith.town can’t be reached.')
  expect(names(element)).toHaveLength(2)
})

const DAY = 24 * 60 * 60_000
const NOON = new Date(2026, 5, 10, 12).getTime()
const ROLLS: RollRow[] = [
  { id: 'old', at: NOON - 7 * DAY, who: 'Jo', what: '1d20', result: '4' },
  {
    id: 'new',
    at: NOON,
    who: 'Mira',
    character: 'Ash',
    what: 'Agility',
    result: '17',
    tone: 'good',
    action: { label: '+1 Dark' }
  },
  { id: 'gm', at: NOON - 1, who: 'Dev', character: 'Tam', what: 'Morale', result: '9', byGm: true }
]

async function list(rolls: readonly RollRow[]): Promise<StRollList> {
  const element = document.createElement('st-roll-list') as StRollList
  element.rolls = rolls
  element.locale = 'en-US'
  document.body.append(element)
  await settle(element)
  return element
}
const rows = (element: Element): string[] =>
  [...(element.shadowRoot?.querySelectorAll('li') ?? [])].map(each =>
    (each.textContent ?? '').replace(/\s+/g, ' ').trim()
  )

test('rolls read newest first under their days, with who rolled for whom', async () => {
  const element = await list(ROLLS)
  const days = [...(element.shadowRoot?.querySelectorAll('[part="day"]') ?? [])]
  expect(days).toHaveLength(2)
  const [first, second, third] = rows(element)
  expect(first).toMatch(/^Ash Agility Mira, 12:00.PM 17 \+1 Dark$/)
  expect(second).toStartWith('Tam Morale Rolled by the GM,')
  expect(third).toStartWith('Jo 1d20')
  expect(element.shadowRoot?.querySelector('[part~="result-good"]')).not.toBeNull()
})

test('a new roll is said aloud, an older page is not', async () => {
  const element = await list(ROLLS.slice(1))
  const said = () => element.shadowRoot?.querySelector('[role="status"]')?.textContent
  element.rolls = ROLLS
  await settle(element)
  expect(said()).toBe('')
  element.rolls = [...ROLLS, { id: 'x', at: NOON + 1, who: 'Jo', what: '1d6', result: '2' }]
  await settle(element)
  expect(said()).toBe('Jo, 1d6: 2')
})

test('a roll’s button names the roll, and older ones are asked for once', async () => {
  const element = await list(ROLLS)
  const heard: unknown[] = []
  for (const name of ['st-roll-action', 'st-more'])
    element.addEventListener(name, event => heard.push((event as CustomEvent).detail))
  buttons(element)[0]?.click()
  element.more = true
  await settle(element)
  const older = buttons(element).at(-1)
  older?.click()
  element.busy = true
  await settle(element)
  older?.click()
  expect(heard).toEqual([{ id: 'new' }, null])
})

test('says what the GM changed in one line, and nothing with nothing to say', async () => {
  const element = document.createElement('st-gm-edits') as StGmEdits
  document.body.append(element)
  await settle(element)
  expect(words(element)).toBe('')
  element.changes = ['HP', 'Stress', 'HP']
  await settle(element)
  expect(words(element)).toStartWith('While you were away, your GM changed HP and Stress.')
  element.changes = ['a', 'b', 'c', 'd', 'e', 'f']
  await settle(element)
  expect(words(element)).toContain('changed a, b, c, d, and 2 more.')
})
