import { afterEach, describe, expect, jest, test } from 'bun:test'
import type { StCampaignCard } from '../src/kith/campaign-card'
import type { KithSide, KithSideTable } from '../src/kith/side'
import { KithSideReader, kithAnswerWanted } from '../src/kith/side'
import type { StKithTab } from '../src/kith/tab'
import '../src/kith/tab'
import type { StSwitch } from '../src/switch'

const SOON = Math.floor(Date.now() / 1000) + 86_400
const table = (over: Partial<KithSideTable> = {}): KithSideTable => ({
  campaignId: 'c1',
  name: 'The Salt Road',
  url: 'https://kith.town/table/campaign/c1',
  runs: false,
  member: true,
  next: {
    sessionId: 's1',
    startsAt: SOON,
    canAnswer: true,
    myIntent: null,
    tally: { in: 1, maybe: 0, out: 0 }
  },
  channel: null,
  recent: [],
  ...over
})
const LINKED: KithSide = { table: table() }
const AWAY: KithSide = { table: null, why: 'away' }

/** Site calls whose reads answer in turn, the last one ever after. */
function site(...answers: readonly (KithSide | Error)[]) {
  const reads: boolean[] = []
  const saved: unknown[] = []
  const calls = {
    read: async (again: boolean): Promise<KithSide> => {
      const answer = answers[Math.min(reads.length, answers.length - 1)]
      reads.push(again)
      if (answer === undefined || answer instanceof Error) throw answer
      return answer
    },
    answer: async (sessionId: string, answer: string): Promise<KithSide> => {
      saved.push([sessionId, answer])
      const next = { ...table().next!, myIntent: 'in' as const }
      return { table: table({ next }) }
    },
    hide: async (hidden: boolean): Promise<KithSide> => {
      saved.push(hidden)
      return { table: null, hidden }
    }
  }
  return { calls, reads, saved }
}

const turns = async (): Promise<void> => {
  for (let turn = 0; turn < 8; turn += 1) await Promise.resolve()
}
const comeBack = async (): Promise<void> => {
  document.dispatchEvent(new Event('visibilitychange'))
  await turns()
}

const stops: (() => void)[] = []
const open = async (reader: KithSideReader): Promise<void> => {
  stops.push(reader.subscribe(() => undefined))
  await turns()
}

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  document.body.replaceChildren()
  jest.useRealTimers()
})

describe('KithSideReader', () => {
  test('reads when somebody listens, and again as they come back', async () => {
    const { calls, reads } = site(LINKED)
    const reader = new KithSideReader(calls)
    expect(reads).toEqual([])
    await open(reader)
    expect(reader.snapshot().side).toBe(LINKED)
    await comeBack()
    expect(reads).toEqual([false, true])
    stops.pop()?.()
    await comeBack()
    expect(reads).toHaveLength(2)
  })

  test('Kith.town away for a moment takes nothing off the page', async () => {
    const reader = new KithSideReader(site(LINKED, AWAY).calls)
    await open(reader)
    await comeBack()
    expect(reader.snapshot().side).toBe(LINKED)
  })

  test('what an earlier page read is drawn at once, and gives way to the first answer', async () => {
    const reader = new KithSideReader({ ...site(AWAY).calls, last: LINKED })
    expect(reader.snapshot().side).toBe(LINKED)
    await open(reader)
    expect(reader.snapshot().side).toBe(AWAY)
  })

  test('a failed read is said only while nothing was read, and asked again', async () => {
    const reader = new KithSideReader(site(new Error('No connection'), LINKED, new Error()).calls)
    await open(reader)
    expect(reader.snapshot()).toEqual({ failed: 'No connection' })
    await comeBack()
    expect(reader.snapshot()).toEqual({ side: LINKED })
    await comeBack()
    expect(reader.snapshot()).toEqual({ side: LINKED })
  })

  test('a read that set out before an answer was saved never replaces it', async () => {
    const { calls } = site(LINKED)
    let late: (side: KithSide) => void = () => undefined
    let slow = false
    const reader = new KithSideReader({
      ...calls,
      read: again => (slow ? new Promise<KithSide>(resolve => (late = resolve)) : calls.read(again))
    })
    await open(reader)
    slow = true
    await comeBack()
    await reader.answer('in')
    late(LINKED)
    await turns()
    expect(reader.snapshot().side?.table?.next?.myIntent).toBe('in')
  })

  test('each minute it asks again, but not for a hidden tab', async () => {
    jest.useFakeTimers()
    const shown = site(LINKED)
    await open(new KithSideReader(shown.calls))
    const hidden = site({ table: null, hidden: true })
    await open(new KithSideReader(hidden.calls))
    jest.advanceTimersByTime(60_000)
    await turns()
    expect(shown.reads).toHaveLength(2)
    expect(hidden.reads).toHaveLength(1)
  })

  test('one still being set up is asked for twice soon after', async () => {
    jest.useFakeTimers()
    const { calls, reads } = site({ table: null, why: 'setup' })
    await open(new KithSideReader(calls))
    jest.advanceTimersByTime(5_000)
    await turns()
    jest.advanceTimersByTime(20_000)
    await turns()
    expect(reads).toHaveLength(3)
  })

  test('says whether the next session wants this reader’s answer', () => {
    expect(kithAnswerWanted(LINKED)).toBe(true)
    expect(kithAnswerWanted(AWAY)).toBe(false)
    expect(kithAnswerWanted(undefined)).toBe(false)
    const next = { ...table().next!, startsAt: SOON - 172_800 }
    expect(kithAnswerWanted({ table: table({ next }) })).toBe(false)
  })
})

describe('st-kith-tab', () => {
  async function mount(reader: KithSideReader, attributes = '') {
    document.body.innerHTML = `<st-kith-tab ${attributes}></st-kith-tab>`
    const tab = document.body.firstElementChild as StKithTab
    tab.reader = reader
    const settle = async () => {
      await turns()
      await tab.updateComplete
    }
    await settle()
    await settle()
    const root = tab.shadowRoot
    if (root === null) throw new Error('not drawn')
    return { tab, root, settle }
  }
  const words = (root: ShadowRoot): string => (root.textContent ?? '').replace(/\s+/g, ' ')
  const pick = (root: ShadowRoot): void => {
    root
      .querySelector('st-campaign-card')
      ?.dispatchEvent(new CustomEvent('st-answer', { detail: { answer: 'in' }, bubbles: true }))
  }

  test('a player sees the card and answers on it, with no control over the tab', async () => {
    const { calls, saved } = site(LINKED)
    const { root, settle } = await mount(new KithSideReader(calls))
    expect(root.querySelector<StCampaignCard>('st-campaign-card')?.campaign?.name).toBe(
      'The Salt Road'
    )
    expect(root.querySelector('st-button')).toBeNull()
    pick(root)
    await settle()
    expect(saved).toEqual([['s1', 'in']])
    expect(root.querySelector<StCampaignCard>('st-campaign-card')?.campaign?.answer).toBe('in')
  })

  test('an answer that was not taken says why', async () => {
    const { calls } = site(LINKED)
    const { root, settle } = await mount(
      new KithSideReader({
        ...calls,
        answer: () => Promise.reject(new Error('That session has already started.'))
      })
    )
    pick(root)
    await settle()
    expect(root.querySelector('[role="alert"]')?.textContent).toBe(
      'That session has already started.'
    )
  })

  test('left and come back to while Kith.town is away, the schedule stands', async () => {
    const reader = new KithSideReader(site(LINKED, AWAY).calls)
    reader.subscribe(() => {})()
    await turns()
    expect(reader.snapshot().side).toEqual(LINKED)
    reader.subscribe(() => {})
    await turns()
    expect(reader.snapshot().side).toEqual(LINKED)
  })

  test('an answer saved as Kith.town goes away is the one shown', async () => {
    const reader = new KithSideReader({ ...site(LINKED).calls, answer: async () => AWAY })
    await open(reader)
    await reader.answer('in')
    const { side } = reader.snapshot()
    expect(side?.table?.next?.myIntent).toBe('in')
    expect(kithAnswerWanted(side)).toBe(false)
  })

  test('its GM’s switch hides it from players, and shows it again', async () => {
    const { calls, saved } = site(LINKED)
    const { root, settle } = await mount(new KithSideReader(calls), 'runs runner="Mediator"')
    const shown = (): StSwitch => root.querySelector('st-switch') as StSwitch
    expect(shown().checked).toBe(true)
    shown().toggle()
    // Where it was until that is saved.
    expect(shown().checked).toBe(true)
    await settle()
    expect(saved).toEqual([true])
    expect(words(root)).toContain('Players don’t see this tab')
    expect(shown().checked).toBe(false)
    shown().toggle()
    await settle()
    expect(saved).toEqual([true, false])
  })

  test('says under the switch why it was not saved', async () => {
    const { calls } = site(LINKED)
    const { root, settle } = await mount(
      new KithSideReader({ ...calls, hide: () => Promise.reject(new Error('Kith.town is away.')) }),
      'runs'
    )
    ;(root.querySelector('st-switch') as StSwitch).toggle()
    await settle()
    const said = root.querySelector('[role="alert"]')
    expect(said?.textContent).toBe('Kith.town is away.')
    expect(said?.previousElementSibling?.getAttribute('part')).toBe('foot')
  })

  test('hidden, a player has nothing', async () => {
    const { root } = await mount(new KithSideReader(site({ table: null, hidden: true }).calls))
    expect(root.querySelector('[part]')).toBeNull()
  })

  test('says why there is no campaign, in Kith.town’s words where it gave some', async () => {
    const said = async (side: KithSide, attributes = '') =>
      words((await mount(new KithSideReader(site(side).calls), attributes)).root)
    expect(await said(AWAY)).toContain('Kith.town isn’t answering just now')
    expect(await said({ table: null, why: 'unseated', says: 'It is full.' })).toContain(
      'It is full. The campaign here still works.'
    )
    expect(await said({ table: null, why: 'unseated' }, 'runner="Mediator"')).toContain(
      'Ask your Mediator.'
    )
  })
})
