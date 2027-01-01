import { afterEach, expect, test } from 'bun:test'
import type { StDialog } from '../src/dialog'
import { askWhichToKeep, type StSaveAsk } from '../src/save-ask'

type Question = { id: string; what: string; mine: number; theirs: number }

/** A saved list with these questions, and what was answered. */
function list(...open: Question[]) {
  const listeners = new Set<() => void>()
  const answers: [string, string][] = []
  const set = (next: Question[]) => {
    open = next
    for (const listener of listeners) listener()
  }
  return {
    answers,
    set,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    asks: () => open,
    answer: (ask: Question, keep: 'mine' | 'theirs') => {
      answers.push([ask.id, keep])
      set(open.filter(each => each.id !== ask.id))
    }
  }
}
const words = ({ what, mine, theirs }: Question) => ({
  heading: what,
  mine: String(mine),
  theirs: String(theirs)
})
const shown = () => document.querySelector('st-save-ask') as StSaveAsk | null
const buttons = async () => {
  await shown()?.updateComplete
  return [...(shown()?.renderRoot.querySelectorAll('st-button') ?? [])] as HTMLElement[]
}
const hp = { id: 'a', what: 'Hit Points', mine: 3, theirs: 5 }
const hope = { id: 'b', what: 'Hope', mine: 1, theirs: 2 }

let stop = () => {}
afterEach(() => stop())

test('asks one question after another, and hands on each answer', async () => {
  const saved = list(hp, hope)
  stop = askWhichToKeep(saved, words)
  const [theirs, mine] = await buttons()
  expect(theirs?.textContent).toContain('5')
  expect(mine?.textContent).toContain('3')
  mine?.click()
  expect(shown()?.heading).toBe('Hope')
  ;(await buttons())[0]?.click()
  expect(saved.answers).toEqual([
    ['a', 'mine'],
    ['b', 'theirs']
  ])
  expect(shown()).toBeNull()
})

test('closed without an answer, it is not asked again here, and nothing is answered', async () => {
  const saved = list(hp)
  stop = askWhichToKeep(saved, words)
  await shown()?.updateComplete
  shown()
    ?.renderRoot.querySelector<StDialog>('st-dialog')
    ?.dispatchEvent(new CustomEvent('st-close', { bubbles: true, composed: true }))
  expect(shown()).toBeNull()
  saved.set([hp])
  expect(shown()).toBeNull()
  expect(saved.answers).toEqual([])
  saved.set([hp, hope])
  expect(shown()?.heading).toBe('Hope')
})

test('opens the next question when one is closed, each starting on its words', async () => {
  const field = document.createElement('input')
  document.body.append(field)
  field.focus()
  stop = askWhichToKeep(list(hp, hope), words)
  const inner = async () => {
    await shown()?.updateComplete
    await Bun.sleep(1)
    return shown()?.renderRoot.querySelector<StDialog>('st-dialog')
  }
  expect((await inner())?.open).toBe(true)
  ;(await inner())?.close()
  expect((await inner())?.open).toBe(true)
  expect(shown()?.heading).toBe('Hope')
  expect(shown()?.shadowRoot?.activeElement?.className).toBe('question')
  ;(await inner())?.close()
  await Bun.sleep(1)
  expect(shown()).toBeNull()
  expect(document.activeElement).toBe(field)
  field.remove()
})

test('follows the account’s value, and goes once the question is settled elsewhere', () => {
  const saved = list(hp)
  stop = askWhichToKeep(saved, words)
  saved.set([{ ...hp, theirs: 6 }])
  expect(shown()?.theirs).toBe('6')
  saved.set([])
  expect(shown()).toBeNull()
})

test('takes no answer from the second press of a double press', async () => {
  const saved = list(hp)
  stop = askWhichToKeep(saved, words)
  ;(await buttons())[1]?.dispatchEvent(new MouseEvent('click', { detail: 2, bubbles: true }))
  expect(saved.answers).toEqual([])
})
